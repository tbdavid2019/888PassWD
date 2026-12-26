import { useEffect, useMemo } from 'preact/hooks';

export const SAFARI_COMPOSITION_END_GRACE_MS = 100;

export interface ImeEventTargetLike {
  tagName?: string | null;
  type?: string | null;
  isContentEditable?: boolean | null;
}

export interface ImeKeyboardEventLike {
  key?: string;
  keyCode?: number;
  which?: number;
  isComposing?: boolean;
  target?: EventTarget | ImeEventTargetLike | null;
  preventDefault?: () => void;
}

export interface ImeCompositionState {
  composing: boolean;
  lastCompositionEndAt: number;
  graceMs?: number;
  now?: () => number;
}

export interface ImeCompositionOptions {
  graceMs?: number;
  now?: () => number;
}

export interface ImeCompositionTracker {
  state: ImeCompositionState;
  onCompositionStart: (_event?: unknown) => void;
  onCompositionEnd: (_event?: unknown) => void;
  isComposing: (event?: ImeKeyboardEventLike | null) => boolean;
  isComposingNow: () => boolean;
  preventSubmitOnKeyDown: (event: ImeKeyboardEventLike) => boolean;
  isEscapeDuringIme: (event: ImeKeyboardEventLike) => boolean;
  reset: () => void;
}

const documentImeState: ImeCompositionState = {
  composing: false,
  lastCompositionEndAt: 0,
};

let documentListenersInstalled = false;
const consumedGraceEvents = new WeakSet<object>();

function getNow(state?: ImeCompositionState | null): number {
  if (state?.now) return state.now();
  return Date.now();
}

function getGraceMs(state?: ImeCompositionState | null): number {
  return typeof state?.graceMs === 'number' && state.graceMs >= 0
    ? state.graceMs
    : SAFARI_COMPOSITION_END_GRACE_MS;
}

function isSafariGraceConsumableKey(event?: ImeKeyboardEventLike | null): boolean {
  if (!event) return false;
  return event.key === undefined || event.key === 'Enter' || event.key === 'Escape' || event.key === 'Esc';
}

function checkAndConsumeGraceWindow(
  targetState: ImeCompositionState | null | undefined,
  siblingState: ImeCompositionState | null | undefined,
  event?: ImeKeyboardEventLike | null
): boolean {
  if (!targetState || targetState.lastCompositionEndAt <= 0) return false;
  const elapsed = getNow(targetState) - targetState.lastCompositionEndAt;
  const graceMs = getGraceMs(targetState);
  if (elapsed < 0 || elapsed > graceMs) {
    targetState.lastCompositionEndAt = 0;
    return false;
  }

  // Safari 會在 compositionend 後緊接派發 Enter / Escape keydown；
  // 僅於命中確認或取消鍵時消費並重設時間窗，避免下一次獨立按鍵被誤攔截，
  // 同時以 WeakSet 確保同一事件冒泡至上層（如 document / window）時維持一致判斷。
  if (event && isSafariGraceConsumableKey(event)) {
    consumedGraceEvents.add(event);
    targetState.lastCompositionEndAt = 0;
    if (siblingState) siblingState.lastCompositionEndAt = 0;
  }
  return true;
}

/**
 * 註冊全域（document capture 階段）IME 組字狀態追蹤，
 * 讓沒有直接掛載 onCompositionStart/End 的 window/document Esc 監聽也能完整防護 Safari 與各瀏覽器 IME。
 */
export function ensureDocumentImeListeners(): void {
  if (documentListenersInstalled || typeof document === 'undefined') return;
  documentListenersInstalled = true;

  document.addEventListener(
    'compositionstart',
    () => {
      documentImeState.composing = true;
      documentImeState.lastCompositionEndAt = 0;
    },
    true
  );

  document.addEventListener(
    'compositionupdate',
    () => {
      documentImeState.composing = true;
    },
    true
  );

  document.addEventListener(
    'compositionend',
    () => {
      documentImeState.composing = false;
      documentImeState.lastCompositionEndAt = Date.now();
    },
    true
  );
}

/** 僅供測試重設全域 document IME 狀態使用。 */
export function resetDocumentImeStateForTests(): void {
  documentImeState.composing = false;
  documentImeState.lastCompositionEndAt = 0;
}

export function createImeCompositionState(options?: ImeCompositionOptions): ImeCompositionState {
  return {
    composing: false,
    lastCompositionEndAt: 0,
    graceMs: options?.graceMs,
    now: options?.now,
  };
}

/**
 * 判斷目前鍵盤事件是否正處於 IME 組字期間（或 Safari compositionend 後緊接派發的緩衝時間窗）。
 */
export function isImeComposing(
  event?: ImeKeyboardEventLike | null,
  state?: ImeCompositionState | null
): boolean {
  if (event && consumedGraceEvents.has(event)) {
    return true;
  }

  if (
    event?.isComposing === true ||
    event?.keyCode === 229 ||
    event?.which === 229 ||
    event?.key === 'Process'
  ) {
    return true;
  }

  if (state?.composing === true || documentImeState.composing === true) {
    return true;
  }

  if (checkAndConsumeGraceWindow(state, documentImeState, event)) {
    return true;
  }

  if (checkAndConsumeGraceWindow(documentImeState, state, event)) {
    return true;
  }

  return false;
}

/**
 * 判斷事件目標是否為表單內可能因 Enter 觸發原生 submit 的單行輸入欄位。
 * 多行 textarea、select、button 與非文字控制項不攔截 Enter。
 */
export function isSingleLineFormInputTarget(
  target: EventTarget | ImeEventTargetLike | null | undefined
): boolean {
  if (!target || typeof target !== 'object') return true;
  const element = target as ImeEventTargetLike;
  const tagName = typeof element.tagName === 'string' ? element.tagName.toUpperCase() : '';
  if (!tagName) return true;
  if (tagName === 'TEXTAREA' || tagName === 'SELECT' || tagName === 'BUTTON' || element.isContentEditable) {
    return false;
  }
  if (tagName === 'INPUT') {
    const inputType = typeof element.type === 'string' ? element.type.toLowerCase() : 'text';
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'hidden'].includes(inputType);
  }
  return false;
}

/**
 * 攔截 `<form>` 內單行 `<input>` 在 IME 組字期間或剛結束組字時按 `Enter` 的預設送出行為。
 * 回傳 `true` 代表已呼叫 `preventDefault()` 並應中止後續 Enter 處理。
 */
export function preventImeFormSubmitOnKeyDown(
  event: ImeKeyboardEventLike,
  state?: ImeCompositionState | null
): boolean {
  if (event.key !== 'Enter') return false;
  if (!isSingleLineFormInputTarget(event.target)) return false;
  if (!isImeComposing(event, state)) return false;
  event.preventDefault?.();
  return true;
}

/**
 * 判斷 `Escape` 鍵是否於 IME 組字期間或 Safari 剛結束組字時間窗內觸發，
 * 避免按下 `Esc` 取消組字候選框時誤關對話框、選單或清空搜尋欄。
 */
export function isEscapeDuringIme(
  event: ImeKeyboardEventLike,
  state?: ImeCompositionState | null
): boolean {
  if (event.key !== 'Escape' && event.key !== 'Esc') return false;
  return isImeComposing(event, state);
}

export function createImeCompositionTracker(options?: ImeCompositionOptions): ImeCompositionTracker {
  const state = createImeCompositionState(options);

  const onCompositionStart = () => {
    state.composing = true;
    state.lastCompositionEndAt = 0;
  };

  const onCompositionEnd = () => {
    state.composing = false;
    state.lastCompositionEndAt = getNow(state);
  };

  return {
    state,
    onCompositionStart,
    onCompositionEnd,
    isComposing: (event) => isImeComposing(event, state),
    isComposingNow: () => state.composing || documentImeState.composing,
    preventSubmitOnKeyDown: (event) => preventImeFormSubmitOnKeyDown(event, state),
    isEscapeDuringIme: (event) => isEscapeDuringIme(event, state),
    reset: () => {
      state.composing = false;
      state.lastCompositionEndAt = 0;
    },
  };
}

/**
 * Preact Hook：為表單、搜尋框與對話框提供穩定的同步 IME 組字追蹤與 keydown 防護方法。
 */
export function useImeComposition(options?: ImeCompositionOptions): ImeCompositionTracker {
  useEffect(() => {
    ensureDocumentImeListeners();
  }, []);

  return useMemo(
    () => createImeCompositionTracker(options),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
}
