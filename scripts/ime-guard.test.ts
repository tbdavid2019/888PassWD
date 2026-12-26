import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  SAFARI_COMPOSITION_END_GRACE_MS,
  createImeCompositionTracker,
  ensureDocumentImeListeners,
  isEscapeDuringIme,
  isImeComposing,
  preventImeFormSubmitOnKeyDown,
  resetDocumentImeStateForTests,
} from '../webapp/src/utils/ime';

function makeKeyboardEvent(overrides: {
  key?: string;
  keyCode?: number;
  which?: number;
  isComposing?: boolean;
  target?: { tagName?: string; type?: string; isContentEditable?: boolean } | null;
}) {
  let defaultPrevented = false;
  return {
    ...overrides,
    preventDefault() {
      defaultPrevented = true;
    },
    get defaultPrevented() {
      return defaultPrevented;
    },
  };
}

test('IME: detects event.isComposing, keyCode 229, which 229, and Process key', () => {
  assert.equal(isImeComposing(makeKeyboardEvent({ key: 'Enter', isComposing: true })), true);
  assert.equal(isImeComposing(makeKeyboardEvent({ key: 'Enter', keyCode: 229 })), true);
  assert.equal(isImeComposing(makeKeyboardEvent({ key: 'Escape', which: 229 })), true);
  assert.equal(isImeComposing(makeKeyboardEvent({ key: 'Process', keyCode: 229 })), true);
  assert.equal(isImeComposing(makeKeyboardEvent({ key: 'Enter', keyCode: 13, isComposing: false })), false);
});

test('IME: tracks compositionstart/compositionend and Safari post-compositionend Enter grace window', () => {
  let now = 1_000;
  const tracker = createImeCompositionTracker({ now: () => now });

  assert.equal(tracker.isComposingNow(), false);
  tracker.onCompositionStart();
  assert.equal(tracker.isComposingNow(), true);
  assert.equal(tracker.isComposing(makeKeyboardEvent({ key: 'Enter', isComposing: false })), true);

  // Safari: compositionend fires immediately before keydown(Enter)
  tracker.onCompositionEnd();
  assert.equal(tracker.isComposingNow(), false);

  now += 25; // within 100ms Safari grace window
  const safariEnter = makeKeyboardEvent({ key: 'Enter', isComposing: false, target: { tagName: 'INPUT', type: 'text' } });
  assert.equal(tracker.preventSubmitOnKeyDown(safariEnter), true);
  assert.equal(safariEnter.defaultPrevented, true);

  // Bubbling of the SAME event should still be treated as IME-guarded
  assert.equal(tracker.isComposing(safariEnter), true);

  // A subsequent Enter (even still within 100ms) must NOT be blocked after window consumption
  now += 10;
  const secondEnter = makeKeyboardEvent({ key: 'Enter', isComposing: false, target: { tagName: 'INPUT', type: 'text' } });
  assert.equal(tracker.preventSubmitOnKeyDown(secondEnter), false);
  assert.equal(secondEnter.defaultPrevented, false);
});

test('IME: Safari grace window expires after 100ms', () => {
  let now = 5_000;
  const tracker = createImeCompositionTracker({ now: () => now });

  tracker.onCompositionStart();
  tracker.onCompositionEnd();
  now += SAFARI_COMPOSITION_END_GRACE_MS + 1;

  const enterAfterWindow = makeKeyboardEvent({ key: 'Enter', isComposing: false, target: { tagName: 'INPUT', type: 'text' } });
  assert.equal(tracker.preventSubmitOnKeyDown(enterAfterWindow), false);
  assert.equal(enterAfterWindow.defaultPrevented, false);
});

test('IME: preventImeFormSubmitOnKeyDown only blocks single-line form inputs and not textarea/submit buttons', () => {
  const tracker = createImeCompositionTracker({ now: () => 2_000 });
  tracker.onCompositionStart();

  const textInputEnter = makeKeyboardEvent({ key: 'Enter', isComposing: true, target: { tagName: 'INPUT', type: 'text' } });
  assert.equal(preventImeFormSubmitOnKeyDown(textInputEnter, tracker.state), true);
  assert.equal(textInputEnter.defaultPrevented, true);

  const passwordInputEnter = makeKeyboardEvent({ key: 'Enter', keyCode: 229, target: { tagName: 'INPUT', type: 'password' } });
  assert.equal(preventImeFormSubmitOnKeyDown(passwordInputEnter, tracker.state), true);
  assert.equal(passwordInputEnter.defaultPrevented, true);

  const textareaEnter = makeKeyboardEvent({ key: 'Enter', isComposing: true, target: { tagName: 'TEXTAREA' } });
  assert.equal(preventImeFormSubmitOnKeyDown(textareaEnter, tracker.state), false);
  assert.equal(textareaEnter.defaultPrevented, false);

  const submitButtonEnter = makeKeyboardEvent({ key: 'Enter', isComposing: true, target: { tagName: 'INPUT', type: 'submit' } });
  assert.equal(preventImeFormSubmitOnKeyDown(submitButtonEnter, tracker.state), false);
  assert.equal(submitButtonEnter.defaultPrevented, false);

  const nonEnterKey = makeKeyboardEvent({ key: 'a', isComposing: true, target: { tagName: 'INPUT', type: 'text' } });
  assert.equal(preventImeFormSubmitOnKeyDown(nonEnterKey, tracker.state), false);
  assert.equal(nonEnterKey.defaultPrevented, false);
});

test('IME: isEscapeDuringIme prevents closing dialogs/menus or clearing search during composition and Safari grace window', () => {
  let now = 10_000;
  const tracker = createImeCompositionTracker({ now: () => now });

  assert.equal(isEscapeDuringIme(makeKeyboardEvent({ key: 'Escape', isComposing: true })), true);
  assert.equal(isEscapeDuringIme(makeKeyboardEvent({ key: 'Escape', keyCode: 229 })), true);
  assert.equal(isEscapeDuringIme(makeKeyboardEvent({ key: 'Enter', isComposing: true })), false);

  tracker.onCompositionStart();
  assert.equal(tracker.isEscapeDuringIme(makeKeyboardEvent({ key: 'Escape', isComposing: false })), true);

  // Safari: compositionend immediately followed by Escape
  tracker.onCompositionEnd();
  now += 15;
  const firstEsc = makeKeyboardEvent({ key: 'Escape', isComposing: false });
  assert.equal(tracker.isEscapeDuringIme(firstEsc), true);
  // Same event bubbling to document/window remains protected
  assert.equal(isEscapeDuringIme(firstEsc, tracker.state), true);

  // Second Escape should now proceed to close dialog/clear search
  now += 15;
  const secondEsc = makeKeyboardEvent({ key: 'Escape', isComposing: false });
  assert.equal(tracker.isEscapeDuringIme(secondEsc), false);
});

test('IME: document-level capture listeners protect window/document Escape listeners without local state', () => {
  const listeners = new Map<string, Array<() => void>>();
  const originalDocument = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    addEventListener(type: string, fn: () => void) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
  };

  try {
    resetDocumentImeStateForTests();
    ensureDocumentImeListeners();

    const startListeners = listeners.get('compositionstart') || [];
    const endListeners = listeners.get('compositionend') || [];
    assert.ok(startListeners.length >= 1);
    assert.ok(endListeners.length >= 1);

    for (const fn of startListeners) fn();
    assert.equal(isEscapeDuringIme(makeKeyboardEvent({ key: 'Escape', isComposing: false })), true);

    for (const fn of endListeners) fn();
    const safariEsc = makeKeyboardEvent({ key: 'Escape', isComposing: false });
    assert.equal(isEscapeDuringIme(safariEsc), true);

    const followUpEsc = makeKeyboardEvent({ key: 'Escape', isComposing: false });
    assert.equal(isEscapeDuringIme(followUpEsc), false);
  } finally {
    resetDocumentImeStateForTests();
    if (originalDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = originalDocument;
    }
  }
});

test('IME: all target components wire IME protection consistently', () => {
  const root = path.resolve(process.cwd());
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

  const confirmDialog = read('webapp/src/components/ConfirmDialog.tsx');
  assert.match(confirmDialog, /isEscapeDuringIme/);
  assert.match(confirmDialog, /ensureDocumentImeListeners/);
  assert.match(confirmDialog, /preventSubmitOnKeyDown/);
  assert.match(confirmDialog, /onCompositionStart/);
  assert.match(confirmDialog, /onCompositionEnd/);

  const vaultListPanel = read('webapp/src/components/vault/VaultListPanel.tsx');
  assert.match(vaultListPanel, /isEscapeDuringIme/);
  assert.match(vaultListPanel, /searchIme\.isEscapeDuringIme/);

  const vaultPage = read('webapp/src/components/VaultPage.tsx');
  assert.match(vaultPage, /createMenuOpen.*isEscapeDuringIme|isEscapeDuringIme.*createMenuOpen/s);
  assert.match(vaultPage, /sortMenuOpen.*isEscapeDuringIme|isEscapeDuringIme.*sortMenuOpen/s);
  assert.match(vaultPage, /folderSortMenuOpen.*isEscapeDuringIme|isEscapeDuringIme.*folderSortMenuOpen/s);

  const logCenter = read('webapp/src/components/LogCenterPage.tsx');
  assert.match(logCenter, /log-filter-form/);
  assert.match(logCenter, /filterIme\.preventSubmitOnKeyDown/);

  const authViews = read('webapp/src/components/AuthViews.tsx');
  assert.match(authViews, /unlockIme\.preventSubmitOnKeyDown/);
  assert.match(authViews, /registerIme\.preventSubmitOnKeyDown/);
  assert.match(authViews, /loginIme\.preventSubmitOnKeyDown/);

  const recoverTwoFactor = read('webapp/src/components/RecoverTwoFactorPage.tsx');
  assert.match(recoverTwoFactor, /formIme\.preventSubmitOnKeyDown/);

  const publicSend = read('webapp/src/components/PublicSendPage.tsx');
  assert.match(publicSend, /formIme\.preventSubmitOnKeyDown/);

  const sendsPage = read('webapp/src/components/SendsPage.tsx');
  assert.match(sendsPage, /onCompositionStart/);
  assert.match(sendsPage, /onCompositionEnd/);
  assert.match(sendsPage, /searchComposing/);
});
