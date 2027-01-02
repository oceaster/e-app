// THE ACCOUNT-WIDE USER SETTINGS PANEL, AS ONE MOUNTABLE OBJECT.
//
// Ported from Diana's prototype (/home/diana/Documents/UserSettings/index.html) and her handoff
// beside it (DESIGN-SPEC.md, 2026-10-30). Her words, her four sections, her geometry, her
// attention behaviour, and exactly one change of substance: the panel now reads and writes the
// account document the cloud already serves instead of localStorage. Every sentence a player
// reads is copied from her spec's "Exact production copy" section rather than re-written, because
// a settings panel that speaks its own dialect on each surface is how a household ends up with
// four of them.
//
// WHAT THIS FILE IS NOT. It is not a page, a route or a link to e-server: e-server is a different
// product on a different origin, and a `Settings` row that navigates there would take the player
// away from the account they were editing. It draws a modal over whatever surface mounted it.
//
// ONE COMPONENT, HOST PALETTE. Diana's frozen token contract is five inputs — --surface, --border,
// --text, --muted, --accent — and site/account-control.css maps them from the host's own
// declarations (its header says how). Nothing here names a colour, a font size outside her
// measurements, or a surface's product palette. The panel looks like Easter Company on both sites
// because both sites are the host and both publish the same five tokens.
//
// THE STYLESHEET TRAVELS WITH THE MODULE. site/account-control.mjs injects
// site/account-control.css resolved against its OWN url, so the corporate site — which imports
// this module over the network from launcher.easter.company — gets the panel's rules without
// adding a line to its markup. That is also why nothing in this file is scoped to a class a page
// has to remember to set.
//
// WHAT A HOST MAY ADD, AND WHAT IT COSTS WHEN IT ADDS NOTHING. e-server mounts this same file
// (vendored byte for byte as api/profile_assets/user-settings.mjs) and it is a different product
// with two things this panel does not assume: a theme that belongs to the INSTANCE rather than to
// the person, and the sentences its own proxy can say. Both arrive through the seam the caller
// already hands in, both are optional, and with no seam beyond
// `settingsRead`/`settingsSave`/`settingsLanguages` the rendered panel is exactly what the
// launcher and the corporate page ship today:
//
//   (the editor row is NOT one of them: since 2026-11-08 it is a real switch on every surface -
//   Owen, "vim keys are disabled on the site, need to be enabled globally" - and the preference
//   round-trips through the account document the cloud already carries.)
//   seam.instanceTheme = {heading, helper, values, current, onPick}
//                                          an extra group in this sheet's own markup, first in the
//                                          body, for a preference that is the INSTANCE's. It is
//                                          the theme row when a host's theme is shared, so the
//                                          personal "Preferred Theme" section is not drawn beside
//                                          it - two controls writing one preference is a defect,
//                                          not a feature.
//   seam.copy.conflict / .readFailed / .catalogueUnavailable
//                                          this panel's own words, or the host's when it has a
//                                          truer one: a stale revision must say the settings
//                                          changed somewhere else, and a failed read must say so.
//
// THE THREE STATES DIANA SPECIFIES ARE IMPLEMENTED, NOT APPROXIMATED:
//   * Clean: no action buttons at all — not in the DOM's tab order, because they are not in the
//     DOM. Dirty is a semantic comparison of the canonical document against the stored one, so
//     changing a preference and changing it back is clean again.
//   * Save: the request is the whole draft, the revision the read was answered with, and the
//     panel stays visible and busy until the service acknowledges. A failed save keeps every
//     draft, says so, and leaves Save Changes as the retry. Nothing claims to be saved before it
//     is (the flag comes from the service's own answer).
//   * Blocked close: "polite insistence" — the dialog is nudged on X only (0,-6,+6,-3,0 over
//     360ms, then 0,-3,+3,-1.5,0 over 240ms on the second attempt, then no movement at all),
//     both resolution buttons wear the accent outline, and the footer says what is wrong. It is
//     never an error banner, a red fill, a sound or an auto-focused destructive action.
import {AccountError} from './account-client.mjs';
import {createAccountFrame} from './company-auth.mjs';

// ---------------------------------------------------------------------------------------------
// The copy. Diana's spec, sentence for sentence; the two sentences this port had to add are
// marked, because a copy change in four front ends is a decision and not a detail.
// ---------------------------------------------------------------------------------------------
export const COPY = {
  title: 'User Settings',
  subtitle: 'Your preferences, across Easter Company.',
  close: 'Close User Settings',
  language: {
    heading: 'Preferred Language',
    help: 'Automatic uses your device language, then English (US).',
    automatic: 'Automatic',
    automaticDetail: 'Device language → English (US)',
    search: 'Search languages',
    placeholder: 'Name, region, or language code',
    choose: 'Choose a language',
    // ADDED (not in the spec): the catalogue is a network read, and a picker that silently shows
    // nothing would read as "this account has no languages". The stored language is never
    // rewritten by a failed read, and the sentence says so.
    unavailable: 'The language list could not be loaded. Your saved language is kept.',
    empty: 'No matches. Try a name or code.',
    fetching: 'Fetching languages…',
    saved: 'Your saved language',
    matching: count => `${count} matching languages`,
    always: ' · Automatic always available.'
  },
  theme: { heading: 'Preferred Theme', help: 'Preview a theme before saving.', choices: [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']] },
  chat: {
    heading: 'Preferred Chat Behaviour',
    help: 'Choose what each key combination does in chat.',
    rows: [['enter', 'Enter'], ['shiftEnter', 'Shift+Enter'], ['ctrlEnter', 'Ctrl+Enter']],
    actions: [['submit', 'Submit'], ['queue', 'Submit & Queue'], ['newline', 'New Line'], ['interrupt', 'Interrupt & Submit']]
  },
  // ADDED (2026-11-08, Owen): "vim keys are disabled on the site, need to be enabled globally".
  // The row is a real preference now, on every surface, and it is stored in the account document
  // the cloud already carries (`editor.vim`). This website has no editor, so the sentence says
  // where the preference takes effect instead of promising something this page cannot do.
  editor: { heading: 'Preferred Text Editing Behaviour', label: 'VIM keys',
    help: 'Use Vim keys in the prompt editor. Applies in the e-App and e-server.' },
  git: {
    heading: 'Git identity',
    help: 'When an agent on an e-server commits work for you, you are named as its co-author. Anyone who can see the commit sees this name and address. Leave both empty to not be named.',
    hereHeading: 'On this server',
    hereHelp: 'Used here instead of the one above. Leave both empty to use the one above.',
    name: 'Name', email: 'Email',
    unavailable: 'This cannot be changed here yet.',
    incomplete: 'Enter both a name and a full email address for your Git identity, or leave both empty.'
  },
  status: {
    clean: 'All changes saved.',
    dirty: 'You have unsaved changes.',
    saving: 'Saving your changes…',
    savingButton: 'Saving…',
    waiting: 'Saving your changes… Please wait.',
    // The typographic apostrophe is Diana's, and it is the one a player reads.
    failed: 'Couldn’t save your changes. Try again, or discard them.',
    first: 'You have unsaved changes. Save or discard them to close.',
    again: 'Still editing? Save Changes or Discard Changes to close.'
  },
  buttons: { discard: 'Discard Changes', save: 'Save Changes' },
  announce: { saved: 'Settings saved.', discarded: 'Changes discarded.' }
};

// Diana's numbers, named. A bare number in an animation is a bound nobody can find later.
import {resolveTheme, publishTheme} from './theme-publish.mjs';

const NUDGE_FIRST_MS = 360;
const NUDGE_LATER_MS = 240;
const NUDGE_FIRST_PX = 6;
const NUDGE_LATER_PX = 3;
// cubic-bezier(.22,.61,.36,1) over the whole sequence: the same curve on both attempts, so the
// second nudge is a smaller version of the first rather than a different gesture.
const NUDGE_CURVE = 'cubic-bezier(.22,.61,.36,1)';
// Outlines stay for 2400ms after the first attempt and 4000ms after each later one; the third
// attempt stops removing them at all (Diana: "keep both outlines ... visible until next
// preference edit, successful save, or discard").
const ATTENTION_FIRST_MS = 2400;
const ATTENTION_LATER_MS = 4000;
// Attempts inside this window are one attempt: a held Escape is one press with a reader in mind,
// and one announcement is the rule.
const ATTEMPT_COALESCE_MS = 500;
// Search announcements are debounced so typing a name does not narrate every keystroke.
const SEARCH_ANNOUNCE_MS = 150;

const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
// The panel's own copy of a document, so a draft and the snapshot it is compared with can never be
// the same object (the comparison is what decides whether the buttons exist).
const identity = value => ({name: String(value.name ?? ''), email: String(value.email ?? '')});
const clone = value => ({version: value.version, language: value.language, theme: value.theme,
  navigationStyle: value.navigationStyle === 'list' ? 'list' : 'grid',
  // Without its own answer, mobile is what the one setting was before the two were split.
  mobileNavigationStyle: (value.mobileNavigationStyle || value.navigationStyle) === 'list' ? 'list' : 'grid',
  sharedAiCompute: value.sharedAiCompute !== false,
  errorReports: value.errorReports !== false,
  // `gitHere` is e-server's alone: this person's identity on that one server (core/co_authors.py).
  ...Object.fromEntries(['git', 'gitHere'].filter(key => isObject(value[key])).map(key => [key, identity(value[key])])),
  chat: {enter: value.chat.enter, shiftEnter: value.chat.shiftEnter, ctrlEnter: value.chat.ctrlEnter},
  editor: {vim: value.editor.vim === true}});
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
// A default document for the moments before the first answer arrives: the same defaults the
// service writes (api/settings_document.py), so the panel never shows a shape the cloud cannot
// produce. It is replaced by the real document the moment a read answers.
const freshDocument = () => ({version: 1, language: 'auto', theme: 'system', navigationStyle: 'grid', mobileNavigationStyle: 'grid', sharedAiCompute: true, errorReports: true, chat: {enter: 'submit', shiftEnter: 'newline', ctrlEnter: 'interrupt'}, editor: {vim: false}});

// Search matching for the language picker: case and diacritics folded, and the hyphenated BCP-47
// spelling of a code accepted as an alias for Minecraft's underscore form (`en-US` finds `en_us`).
const fold = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** What this host can do beyond the account document, and what it would rather say.
 *
 * Every field is optional and read once, at mount: a host that supplies none of them gets this
 * panel exactly as the launcher and the corporate page ship it.
 */
function hostOf(seam) {
  const copy = seam && isObject(seam.copy) ? seam.copy : {};
  const instance = seam && isObject(seam.instanceTheme) ? seam.instanceTheme : null;
  const text = value => typeof value === 'string' && value ? value : null;
  return {
    // Read through this object each time, so a host can supply a sentence that becomes true
    // part-way through a session (a catalogue route that answers "not published yet" today and a
    // plain failure tomorrow are two different facts).
    copy,
    said: name => text(copy[name]),
    instance: instance && Array.isArray(instance.values) && instance.values.length
      ? {heading: text(instance.heading), helper: text(instance.helper),
         values: instance.values, current: instance.current, onPick: instance.onPick,
         draft: instance.draft === true}
      : null
  };
}

export function openUserSettings({seam, opener = null, document: doc = globalThis.document, window: win = globalThis.window} = {}) {
  if (!seam || !doc) return null;
  // One dialog per page: the corporate site and this site both mount the control once, and a
  // second Settings row opening a second dialog is not a state anyone asked to see.
  panel ??= createPanel({seam, doc, win, host: hostOf(seam)});
  return panel.open(opener);
}

let panel = null;

function createPanel({seam, doc, win, host}) {
  const el = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (className, text) => {
    const node = el('button', className, text);
    node.type = 'button';
    return node;
  };

  // ---- the elements, built once -------------------------------------------------------------
  const dialog = el('dialog', 'web-user-settings');
  dialog.id = 'easter-user-settings';
  const {shell,head,title,subtitle,closeButton,body,foot} = createAccountFrame(dialog, {
    title: COPY.title, titleId: 'es-settings-title', description: COPY.subtitle, document: doc,
  });
  shell.classList.add('es-shell');
  head.classList.add('es-head');
  title.tabIndex = -1;
  subtitle.classList.add('es-sub');
  subtitle.id = 'es-settings-subtitle';
  closeButton.classList.add('es-close');
  closeButton.setAttribute('aria-label', COPY.close);
  body.classList.add('es-body');

  // The instance's own look (optional) -------------------------------------------------------
  // A host whose theme belongs to the whole deployment supplies this group, and it is drawn with
  // THIS sheet's markup — a section, a fieldset, a legend, `.es-help`, `.es-segments` — so it is
  // the same object as the rest of the panel rather than a row bolted on. It takes the place of
  // the personal theme section: one preference, one control.
  const instanceSection = host.instance ? el('section') : null;
  const instanceInputs = new Map();
  if (host.instance) {
    const fieldset = el('fieldset');
    const legend = el('legend', null, host.instance.heading || COPY.theme.heading);
    const help = el('p', 'es-help', host.instance.helper || COPY.theme.help);
    const segments = el('div', 'es-segments');
    for (const [value, label] of host.instance.values) {
      const wrapper = el('label');
      const input = el('input');
      input.type = 'radio';
      input.name = 'es-instance-theme';
      input.value = value;
      wrapper.append(input, el('span', null, label));
      segments.append(wrapper);
      instanceInputs.set(value, input);
    }
    fieldset.append(legend, help, segments);
    instanceSection.append(fieldset);
  }

  // Preferred Language -----------------------------------------------------------------------
  const languageSection = el('section');
  const languageHeading = el('h3', null, COPY.language.heading);
  const languageHelp = el('p', 'es-help', COPY.language.help);
  const languageToggle = button('es-wide');
  languageToggle.setAttribute('aria-expanded', 'false');
  languageToggle.setAttribute('aria-controls', 'es-language-picker');
  const languageChoice = el('span', 'es-choice');
  const languageName = el('span', null, COPY.language.automatic);
  const languageDetail = el('span', 'es-secondary', COPY.language.automaticDetail);
  // The native name is isolated in both directions: `Automatic` and `English (United States)` are
  // this panel's own words, but `العربية` is a language's own name, and mixing them in one line
  // without isolation reorders the Arabic. Diana's spec asks for bdi on both, with dir=auto.
  languageName.dir = 'auto';
  languageDetail.dir = 'auto';
  languageChoice.append(languageName, languageDetail);
  languageToggle.append(languageChoice, el('span', 'es-chevron', '⌄'));
  const picker = el('div', 'es-picker');
  picker.id = 'es-language-picker';
  picker.hidden = true;
  const searchLabel = el('label', null, COPY.language.search);
  searchLabel.htmlFor = 'es-language-search';
  const searchInput = el('input');
  searchInput.type = 'search';
  searchInput.id = 'es-language-search';
  searchInput.placeholder = COPY.language.placeholder;
  searchInput.autocomplete = 'off';
  const listLabel = el('label', null, COPY.language.choose);
  listLabel.htmlFor = 'es-language-list';
  listLabel.className = 'es-picker-label';
  const list = el('select');
  list.id = 'es-language-list';
  list.size = 5;
  const count = el('p', 'es-help');
  count.setAttribute('role', 'status');
  count.setAttribute('aria-live', 'polite');
  picker.append(searchLabel, searchInput, listLabel, list, count);
  languageSection.append(languageHeading, languageHelp, languageToggle, picker);

  // Preferred Theme ---------------------------------------------------------------------------
  const themeSection = el('section');
  const themeFieldset = el('fieldset');
  const themeLegend = el('legend', null, COPY.theme.heading);
  const themeHelp = el('p', 'es-help', COPY.theme.help);
  const themeSegments = el('div', 'es-segments');
  const themeInputs = new Map();
  for (const [value, label] of COPY.theme.choices) {
    const wrapper = el('label');
    const input = el('input');
    input.type = 'radio';
    input.name = 'es-theme';
    input.value = value;
    const text = el('span', null, label);
    wrapper.append(input, text);
    themeSegments.append(wrapper);
    themeInputs.set(value, input);
  }
  themeFieldset.append(themeLegend, themeHelp, themeSegments);
  themeSection.append(themeFieldset);

  // One choice for phones and tablets, one for computers; the app window follows its own device's.
  const navigationSection = el('section');
  const navigationSelects = new Map();
  for (const [key, id, label] of [
    ['mobileNavigationStyle', 'es-mobile-navigation-style', 'Preferred Mobile navigation style'],
    ['navigationStyle', 'es-navigation-style', 'Preferred Desktop navigation style'],
  ]) {
    const row = el('div', 'es-chat-row');
    const text = el('label', null, label);
    const select = el('select');
    text.htmlFor = select.id = id;
    select.append(new Option('Grid', 'grid'), new Option('List', 'list'));
    row.append(text, select);
    navigationSection.append(row);
    navigationSelects.set(key, select);
  }

  // Preferred Chat Behaviour ------------------------------------------------------------------
  const chatSection = el('section');
  const chatHeading = el('h3', null, COPY.chat.heading);
  const chatHelp = el('p', 'es-help', COPY.chat.help);
  chatSection.append(chatHeading, chatHelp);
  const chatSelects = new Map();
  for (const [key, label] of COPY.chat.rows) {
    const row = el('div', 'es-chat-row');
    const labelNode = el('label');
    const id = `es-chat-${key}`;
    labelNode.htmlFor = id;
    // A chip that names a shortcut is not a button and must not look pressable: it is a <kbd>
    // inside the label, which is also why focusing the control focuses the select, not the chip.
    labelNode.append(el('kbd', null, label));
    const select = el('select');
    select.id = id;
    for (const [value, text] of COPY.chat.actions) select.append(new Option(text, value));
    row.append(labelNode, select);
    chatSection.append(row);
    chatSelects.set(key, select);
  }

  // Preferred Text Editing Behaviour ----------------------------------------------------------
  const editorSection = el('section');
  const editorRow = el('div', 'es-editor');
  const editorText = el('div');
  const editorHeading = el('h3', null, COPY.editor.heading);
  const editorHelpLine = el('p', 'es-help', COPY.editor.label);
  const editorState = el('p', 'es-help', COPY.editor.help);
  editorState.id = 'es-vim-help';
  editorText.append(editorHeading, editorHelpLine, editorState);
  // A REAL SWITCH, ON EVERY SURFACE. It used to be a `<span role=switch aria-disabled=true>` with
  // the note "There is no feature behind it, so nothing here pretends there is one" - true until
  // the e-App and e-server grew the preference and the cloud document grew `editor.vim`
  // (easter-co-cloud api/settings_document.py: DOCUMENT_KEYS carry `editor`, EDITOR_KEYS = vim,
  // default false). So the row is a button in the tab order now, space/enter operable, its
  // aria-checked follows the draft, and Save writes it with everything else.
  const editorSwitch = button('es-switch');
  editorSwitch.setAttribute('role', 'switch');
  editorSwitch.setAttribute('aria-checked', 'false');
  editorSwitch.setAttribute('aria-label', COPY.editor.label);
  editorSwitch.setAttribute('aria-describedby', editorState.id);
  editorRow.append(editorText, editorSwitch);
  editorSection.append(editorRow);

  const computeSection = el('section');
  computeSection.id = 'shared-ai-compute';
  const computeRow = el('div', 'es-editor');
  const computeText = el('div');
  const computeLabel = 'Share AI compute with people on my e-server instances';
  const computeHelp = el('p', 'es-help', 'Your requests may run on other members’ computers, and theirs may run on yours. The computer running a request processes its content.');
  computeHelp.id = 'es-compute-help';
  computeText.append(el('h3', null, 'Shared AI compute'), el('p', 'es-help', computeLabel), computeHelp);
  const computeSwitch = button('es-switch');
  computeSwitch.setAttribute('role', 'switch');
  computeSwitch.setAttribute('aria-label', computeLabel);
  computeSwitch.setAttribute('aria-describedby', computeHelp.id);
  computeRow.append(computeText, computeSwitch);
  computeSection.append(computeRow);
  // Health and diagnostics (e-server core/diagnostics.py, e-cloud api/diagnostics.py): on by
  // default, and off here for every server this account owns and every app it signs in to.
  const reportsSection = el('section');
  reportsSection.id = 'error-reports';
  const reportsRow = el('div', 'es-editor');
  const reportsText = el('div');
  const reportsLabel = 'Send error reports to Easter Company';
  const reportsHelp = el('p', 'es-help', 'When something breaks, your apps and the servers you own send what failed and where in the code, with the app version and system type, so it can be fixed. Names, addresses, messages and files are removed first.');
  reportsHelp.id = 'es-reports-help';
  reportsText.append(el('h3', null, 'Error reports'), el('p', 'es-help', reportsLabel), reportsHelp);
  const reportsSwitch = button('es-switch');
  reportsSwitch.setAttribute('role', 'switch');
  reportsSwitch.setAttribute('aria-label', reportsLabel);
  reportsSwitch.setAttribute('aria-describedby', reportsHelp.id);
  reportsRow.append(reportsText, reportsSwitch);
  reportsSection.append(reportsRow);

  // Git identity (Owen, 2027-01-02): the account's, and on an e-server this person's own for that server.
  const gitSection = el('section', 'es-git');
  gitSection.id = 'git-identity';
  const gitNote = el('p', 'es-help', COPY.git.unavailable);
  const gitInputs = new Map();
  const gitGroups = new Map();
  for (const [key, heading, help] of [['git', COPY.git.heading, COPY.git.help], ['gitHere', COPY.git.hereHeading, COPY.git.hereHelp]]) {
    const group = el('fieldset');
    const about = el('p', 'es-help', help);
    about.id = `es-${key}-help`;
    group.setAttribute('aria-describedby', about.id);
    group.append(el('legend', null, heading), about);
    if (key === 'git') group.append(gitNote);
    const fields = el('div', 'es-git-fields');
    for (const field of ['name', 'email']) {
      const label = el('label', null, COPY.git[field]);
      const input = el('input');
      input.type = 'text';
      input.maxLength = field === 'name' ? 120 : 200;
      input.autocomplete = field;
      input.spellcheck = false;
      if (field === 'email') { input.inputMode = 'email'; input.autocapitalize = 'none'; }
      input.oninput = () => { draft[key][field] = input.value; edited(); };
      label.append(input);
      fields.append(label);
      gitInputs.set(`${key}.${field}`, input);
    }
    group.append(fields);
    gitGroups.set(key, group);
    gitSection.append(group);
  }
  const paintGit = () => {
    for (const [key, group] of gitGroups) {
      const held = draft[key];
      group.disabled = !held;
      if (key === 'gitHere') group.hidden = !held; else gitNote.hidden = Boolean(held);
      for (const field of ['name', 'email']) {
        const input = gitInputs.get(`${key}.${field}`), value = held?.[field] || '';
        if (input.value !== value) input.value = value;
      }
    }
  };
  // The first field of an identity that is half there, or whose address is not one.
  const wrongGit = () => {
    for (const key of gitGroups.keys()) {
      const name = draft[key]?.name.trim(), email = draft[key]?.email.trim();
      if (!name && !email) continue;
      if (!name || /[<>]/.test(name)) return gitInputs.get(`${key}.name`);
      if (!/^[^\s<>@]+@[^\s<>@]+$/.test(email)) return gitInputs.get(`${key}.email`);
    }
    return null;
  };

  // PRIVACY (Owen, 2026-12-22; e-cloud api/privacy.py). Public by default. Private: nobody finds
  // or invites this account except with its connection key, 32 characters, made here and good for
  // 30 minutes. It acts at once, outside Save and Discard, because it is a fact about who can
  // reach you rather than a preference waiting to be saved. A host without the two seam calls
  // shows the section disabled and says why (controls that cannot act are disabled, not hidden).
  const privacySection = el('section', 'es-privacy');
  privacySection.id = 'account-privacy';
  const privacyFieldset = el('fieldset');
  const privacyLegend = el('legend', null, 'Privacy');
  const privacyHelp = el('p', 'es-help', 'Public accounts can be found by username and invited to servers. A private account can only be found by someone who types its connection key exactly.');
  const privacySegments = el('div', 'es-segments');
  const privacyInputs = new Map();
  for (const [value, label] of [['public', 'Public'], ['private', 'Private']]) {
    const wrapper = el('label');
    const input = el('input');
    input.type = 'radio';
    input.name = 'es-privacy';
    input.value = value;
    wrapper.append(input, el('span', null, label));
    privacySegments.append(wrapper);
    privacyInputs.set(value, input);
  }
  const keyBox = el('div', 'es-key');
  const keyHelp = el('p', 'es-help', 'Give your connection key to someone you want to find you. It lasts 30 minutes. If it leaks, expire it now: invitations sent with it are withdrawn too.');
  const keyValue = el('output', 'es-key-value');
  keyValue.setAttribute('aria-label', 'Connection key');
  const keyMeta = el('p', 'es-help es-key-meta');
  const keyActions = el('div', 'es-key-actions');
  const keyGenerate = button('es-key-make', 'Generate key');
  const keyCopy = button('es-key-plain', 'Copy');
  const keyExpire = button('es-key-plain es-danger', 'Expire now');
  keyActions.append(keyGenerate, keyCopy, keyExpire);
  keyBox.append(keyHelp, keyValue, keyMeta, keyActions);
  const privacyNote = el('p', 'es-help es-privacy-note');
  privacyNote.setAttribute('role', 'status');
  privacyFieldset.append(privacyLegend, privacyHelp, privacySegments, keyBox, privacyNote);
  privacySection.append(privacyFieldset);
  const privacyAble = typeof seam.privacyRead === 'function' && typeof seam.privacyAct === 'function';
  let privacy = {mode: 'public', key: null};
  let shownKey = null;
  let privacyBusy = false;
  const clock = iso => { try { return new Date(iso).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}); } catch { return iso; } };
  const paintPrivacy = () => {
    const disabled = !privacyAble || privacyBusy;
    for (const [value, input] of privacyInputs) {
      input.checked = privacy.mode === value;
      input.disabled = disabled;
    }
    const isPrivate = privacy.mode === 'private';
    keyBox.hidden = !isPrivate;
    const live = privacy.key && Date.parse(privacy.key.expiresAt) > Date.now();
    if (!live) shownKey = null;
    keyValue.textContent = shownKey ? shownKey.match(/.{1,4}/g).join(' ') : live ? 'A key is active. It is shown only when it is made.' : 'No active key.';
    keyValue.classList.toggle('es-key-shown', Boolean(shownKey));
    keyMeta.textContent = live ? `Expires at ${clock(privacy.key.expiresAt)}.` : '';
    keyGenerate.textContent = live ? 'Make a new key' : 'Generate key';
    keyGenerate.disabled = disabled;
    keyCopy.disabled = disabled || !shownKey;
    keyExpire.disabled = disabled || !live;
    if (!privacyAble) privacyNote.textContent = 'This app cannot change privacy yet. Use the Easter Company website or update the app.';
  };
  const privacyCall = async (work, done) => {
    if (!privacyAble || privacyBusy) return;
    privacyBusy = true; privacyNote.textContent = ''; paintPrivacy();
    try {
      const answer = await work();
      if (answer?.ok && isObject(answer.value)) {
        done(answer.value);
      } else {
        privacyNote.textContent = answer?.error || 'That did not work. Try again.';
      }
    } catch (error) {
      privacyNote.textContent = error?.message || 'That did not work. Try again.';
    }
    privacyBusy = false; paintPrivacy();
  };
  const readPrivacy = () => privacyCall(() => seam.privacyRead(), value => { privacy = {mode: value.mode, key: value.key}; });
  for (const [value, input] of privacyInputs) {
    input.onchange = async () => {
      // The choice shows at once; a refused write puts the stored one back.
      const before = privacy.mode;
      privacy = {...privacy, mode: value};
      let saved = false;
      await privacyCall(() => seam.privacyAct({action: 'mode', mode: value}), answer => {
        saved = true;
        privacy = {mode: answer.mode, key: answer.key}; shownKey = null;
        announce(value === 'private' ? 'Your account is private.' : 'Your account is public.');
      });
      if (!saved) { privacy = {...privacy, mode: before}; paintPrivacy(); }
    };
  }
  keyGenerate.onclick = () => privacyCall(() => seam.privacyAct({action: 'key'}), answer => {
    shownKey = answer.key; privacy = {mode: 'private', key: {expiresAt: answer.expiresAt}};
    announce('New connection key made.');
  });
  keyCopy.onclick = async () => {
    if (!shownKey) return;
    try { await win.navigator.clipboard.writeText(shownKey); privacyNote.textContent = 'Copied.'; }
    catch { privacyNote.textContent = 'Copy did not work. Select the key and copy it.'; }
  };
  keyExpire.onclick = () => privacyCall(() => seam.privacyAct({action: 'expire'}), answer => {
    shownKey = null; privacy = {mode: answer.mode, key: answer.key};
    const n = Number(answer.withdrawn) || 0;
    privacyNote.textContent = n ? `Key expired. ${n} pending invitation${n === 1 ? ' was' : 's were'} withdrawn.` : 'Key expired.';
    announce(privacyNote.textContent);
  });

  // THE INSTANCE ROW TAKES THE THEME ROW'S PLACE, and nothing else moves: with no instance group
  // this is Diana's order exactly (Language, Theme, Chat, Editor), which the launcher's own suite
  // asserts word for word.
  body.append(...(instanceSection
    ? [instanceSection, languageSection, navigationSection, chatSection, editorSection, gitSection, computeSection, reportsSection, privacySection]
    : [languageSection, themeSection, navigationSection, chatSection, editorSection, gitSection, computeSection, reportsSection, privacySection]));

  // The footer: status and the two conditional actions, pinned outside the scrolling body. -----
  foot.classList.add('es-foot');foot.hidden=false;
  const status = el('p', 'es-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('aria-atomic', 'true');
  const mark = el('span', 'es-mark', 'i');
  mark.setAttribute('aria-hidden', 'true');
  const statusText = el('span', null, COPY.status.clean);
  status.append(mark, statusText);
  dialog.setAttribute('aria-labelledby', title.id);
  dialog.setAttribute('aria-describedby', subtitle.id);
  const actions = el('div', 'es-actions');
  actions.hidden = true;
  const discardButton = button('es-discard', COPY.buttons.discard);
  const saveButton = button('es-primary', COPY.buttons.save);
  actions.append(discardButton, saveButton);
  foot.append(status, actions);
  shell.append(head, body, foot);
  dialog.append(shell);
  // Outside the dialog, because the dialog is closed by the time these are said. A live region
  // inside a closed <dialog> is not in the accessibility tree at all.
  const announcer = el('p', 'web-settings-announce');
  announcer.setAttribute('role', 'status');
  announcer.setAttribute('aria-live', 'polite');
  announcer.setAttribute('aria-atomic', 'true');
  doc.body.append(dialog, announcer);

  // ---- state ---------------------------------------------------------------------------------
  let stored = freshDocument();
  let draft = clone(stored);
  let revision = 0;
  let busy = false;
  let touched = false;
  let attempts = 0;
  let lastAttempt = -Infinity;
  let animation = null;
  let flashTimer = null;
  let readSequence = 0;
  let catalogue = null;
  let catalogueState = 'idle';
  let searchTimer = null;
  let open = false;

  const reducedMotion = () => {
    try { return win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true; }
    catch { return false; }
  };
  const systemTheme = () => resolveTheme('system', win);
  // THE THEME IS APPLIED WHERE THE SURFACE CAN USE IT, through the one exported implementation
  // below: the panel, and the control that publishes the account's theme on every page load,
  // must resolve and publish identically or a page would wear two answers.
  const applyTheme = theme => publishTheme(theme, doc, win);
  const dirty = () => !same(draft, stored);
  const setStatus = text => { statusText.textContent = text; };
  const announce = text => { announcer.textContent = ''; win.setTimeout(() => { announcer.textContent = text; }, 0); };

  const paintActions = () => {
    // Clean means the two buttons are not in the DOM's tab order — they are not in the DOM's
    // action row at all. That is Diana's rule, and it is also what keeps a clean panel's Escape
    // from being a question. While a save is in flight they stay where they are, disabled: the
    // request is visible to the player, and Diana's "Saving…" primary button is one of the two.
    actions.hidden = !dirty();
    for (const node of [discardButton, saveButton]) node.disabled = busy;
  };
  const paintLanguage = () => {
    const entry = (catalogue || []).find(row => row.code === draft.language);
    if (draft.language === 'auto' || (!entry && catalogueState === 'ready')) {
      languageName.textContent = COPY.language.automatic;
      languageDetail.textContent = COPY.language.automaticDetail;
      return;
    }
    if (!entry) {
      // A saved language whose list has not arrived is still that language, never "Automatic".
      const tag = draft.language.replace('_', '-');
      let known = '';
      try { known = new Intl.DisplayNames([tag], {type: 'language'}).of(tag); } catch { /* a game-only code */ }
      languageName.textContent = known || draft.language;
      languageDetail.textContent = COPY.language.saved;
      return;
    }
    languageName.textContent = entry.native;
    // The service's `english` is the code itself for every locale whose English name the game's
    // assets do not carry (api/settings_document.py says why). Printing "Deutsch (Deutschland) —
    // de_de" is true; printing an invented English name would not be, so the code stands in.
    languageDetail.textContent = entry.english && entry.english !== entry.code ? `${entry.english} · ${entry.code}` : entry.code;
  };
  const paintEditor = () => {
    editorSwitch.setAttribute('aria-checked', draft.editor.vim === true ? 'true' : 'false');
    computeSwitch.setAttribute('aria-checked', String(draft.sharedAiCompute));
    reportsSwitch.setAttribute('aria-checked', String(draft.errorReports));
  };
  const paintChat = () => {
    for (const [key, select] of navigationSelects) select.value = draft[key];
    for (const [key, select] of chatSelects) select.value = draft.chat[key];
  };
  const paintTheme = () => {
    for (const [value, input] of themeInputs) input.checked = draft.theme === value;
  };
  // An instance row is his deployment's look, not this person's document, unless the host says
  // otherwise (`draft: true` in `seam.instanceTheme`, or an `onPick` that answers `{draft: true}`):
  // then it is the same value as the personal theme section and it follows the draft exactly.
  let instanceDraft = Boolean(host.instance && host.instance.draft === true);
  const instanceValue = () => (instanceDraft ? draft.theme : host.instance.current);
  const paintInstance = () => {
    const current = instanceValue();
    for (const [value, input] of instanceInputs) input.checked = current === value;
  };
  const render = () => {
    paintLanguage();
    paintTheme();
    if (instanceSection) paintInstance();
    paintEditor();
    paintChat();
    paintGit();
    paintActions();
    // The status line follows the draft, except while an attempt is being answered or a save is in
    // flight, where the last word is the one that was just said.
    if (!busy && !attempts) setStatus(dirty() ? COPY.status.dirty : COPY.status.clean);
  };
  // Any edit ends the attention state: Diana's third attempt holds its outlines "until next
  // preference edit, successful save, or discard", and the counter resets on the same events.
  const edited = () => {
    touched = true;
    attempts = 0;
    lastAttempt = -Infinity;
    dialog.classList.remove('es-attend');
    clearTimeout(flashTimer);
    flashTimer = null;
    animation?.cancel();
    animation = null;
    applyTheme(draft.theme);
    render();
  };

  // ---- the language picker -------------------------------------------------------------------
  const renderLanguages = () => {
    const query = fold(searchInput.value);
    const rows = [];
    // Automatic is pinned at the top and is always available, whatever the search says: a player
    // who has typed something wrong can still ask for the device's own language.
    rows.push({code: 'auto', native: COPY.language.automatic, english: COPY.language.automaticDetail, label: `${COPY.language.automatic} — ${COPY.language.automaticDetail}`});
    for (const entry of catalogue || []) {
      const haystack = [fold(entry.native), fold(entry.english), fold(entry.code), fold(entry.code.replace(/_/g, '-'))].join(' ');
      if (query && !haystack.includes(query)) continue;
      const secondary = entry.english && entry.english !== entry.code ? `${entry.english} · ${entry.code}` : entry.code;
      rows.push({...entry, label: `${entry.native} — ${secondary}`});
    }
    const chosen = rows.find(row => row.code === draft.language) || rows[0];
    list.replaceChildren(...rows.map(row => new Option(row.label, row.code)));
    // A selected entry that a filter has removed from the list must not silently become the first
    // row: the value stays on the draft, and the picker says what is selected.
    list.value = chosen.code === draft.language ? draft.language : '';
    // The count is announced politely and debounced; it reports the catalogue's matches, never
    // counting Automatic.
    clearTimeout(searchTimer);
    searchTimer = win.setTimeout(() => {
      if (catalogueState === 'failed') {
        count.textContent = host.said('catalogueUnavailable') || COPY.language.unavailable;
        return;
      }
      if (catalogueState !== 'ready') { count.textContent = COPY.language.fetching; return; }
      const matches = rows.length - 1;
      count.textContent = matches > 0 ? COPY.language.matching(matches) + COPY.language.always : COPY.language.empty;
    }, SEARCH_ANNOUNCE_MS);
  };
  const loadCatalogue = async () => {
    if (catalogueState === 'ready' || catalogueState === 'loading') return;
    catalogueState = 'loading';
    count.textContent = COPY.language.fetching;
    try {
      const answer = await seam.settingsLanguages();
      catalogue = answer.languages;
      catalogueState = 'ready';
      paintLanguage();
      renderLanguages();
    } catch {
      // The stored language is kept and shown; only the choice list is missing, and the count line
      // says so rather than drawing an empty picker.
      catalogueState = 'failed';
      renderLanguages();
    }
  };
  languageToggle.onclick = () => {
    if (picker.hidden) {
      picker.hidden = false;
      languageToggle.setAttribute('aria-expanded', 'true');
      if (catalogueState === 'failed') catalogueState = 'idle';
      void loadCatalogue().then(() => renderLanguages());
      searchInput.focus();
    } else {
      picker.hidden = true;
      languageToggle.setAttribute('aria-expanded', 'false');
    }
  };
  searchInput.oninput = renderLanguages;
  searchInput.onkeydown = event => {
    // ArrowDown out of the search field lands on the chosen row, which is how a native listbox and
    // its search behave everywhere else.
    if (event.key === 'ArrowDown') { event.preventDefault(); list.focus(); }
  };
  list.onchange = () => {
    if (!list.value) return;
    draft.language = list.value;
    edited();
  };
  list.onkeydown = event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      picker.hidden = true;
      languageToggle.setAttribute('aria-expanded', 'false');
      languageToggle.focus();
    }
  };
  for (const [value, input] of themeInputs) input.onchange = () => { if (input.checked) { draft.theme = value; edited(); } };
  for (const [value, input] of instanceInputs) input.onchange = () => {
    if (!input.checked) return;
    let answer = null;
    try { answer = host.instance.onPick ? host.instance.onPick(value) : null; }
    catch { answer = null; }
    // A host that answers `{draft: true}` is telling this panel the instance row IS a document
    // preference (e-server's theme is stored in the account document), so it edits the draft and
    // flows through the same preview, dirty state and Save as everything else.
    if (answer && answer.draft === true) { instanceDraft = true; draft.theme = value; edited(); }
    else paintInstance();
  };
  editorSwitch.onclick = () => {
    draft.editor.vim = draft.editor.vim !== true;
    edited();
  };
  for (const [key, select] of navigationSelects) select.onchange = () => { draft[key] = select.value; edited(); };
  computeSwitch.onclick = () => { draft.sharedAiCompute = !draft.sharedAiCompute; edited(); };
  reportsSwitch.onclick = () => { draft.errorReports = !draft.errorReports; edited(); };
  for (const [key, select] of chatSelects) select.onchange = () => { draft.chat[key] = select.value; edited(); };
  try {
    win.matchMedia?.('(prefers-color-scheme: light)')?.addEventListener('change', () => { if (open && draft.theme === 'system') applyTheme('system'); });
  } catch { /* no live OS listener in this host: the preview still resolves on every change */ }

  // ---- close, and the blocked close ---------------------------------------------------------
  const finish = message => {
    open = false;
    dialog.close();
    try { opener?.focus?.(); } catch { /* the pill can be gone after a sign-out */ }
    if (message) announce(message);
  };
  const requestClose = () => {
    if (busy) { setStatus(COPY.status.waiting); return; }
    if (!dirty()) { finish(''); return; }
    // One attempt per burst: a held Escape is one press, and it is announced once.
    const now = win.performance?.now?.() ?? Date.now();
    if (now - lastAttempt < ATTEMPT_COALESCE_MS) return;
    lastAttempt = now;
    attempts += 1;
    dialog.classList.add('es-attend');
    setStatus(attempts === 1 ? COPY.status.first : COPY.status.again);
    clearTimeout(flashTimer);
    flashTimer = null;
    animation?.cancel();
    animation = null;
    // Movement first and second, none from the third: the nudge is a request to resolve, not a
    // punishment, and it never escalates in distance or volume.
    if (!reducedMotion() && attempts < 3) {
      const distance = attempts === 1 ? NUDGE_FIRST_PX : NUDGE_LATER_PX;
      animation = dialog.animate([
        {transform: 'translateX(0)'},
        {transform: `translateX(-${distance}px)`},
        {transform: `translateX(${distance}px)`},
        {transform: `translateX(-${distance / 2}px)`},
        {transform: 'translateX(0)'}
      ], {duration: attempts === 1 ? NUDGE_FIRST_MS : NUDGE_LATER_MS, easing: NUDGE_CURVE});
    }
    if (attempts < 3) {
      flashTimer = win.setTimeout(() => {
        dialog.classList.remove('es-attend');
        flashTimer = null;
      }, attempts === 1 ? ATTENTION_FIRST_MS : ATTENTION_LATER_MS);
    }
    announce(attempts === 1 ? COPY.status.first : COPY.status.again);
  };
  closeButton.onclick = () => requestClose();
  /* ESCAPE IS HANDLED HERE, BEFORE THE DIALOG IS OFFERED A CANCEL IT WOULD HONOUR.
   * Measured in Chromium (2026-11-08): a modal <dialog> stops honouring `preventDefault()` on
   * `cancel` after a couple of requests, so the THIRD Escape closed the panel with every unsaved
   * change still in it - this file's own suite caught exactly that, and so did e-server.
   * The key is taken in the capture phase and answered by the same two decisions the `cancel`
   * listener below makes, so the guard holds for as many attempts as the person makes.
   * The `cancel` listener stays for the closes that do not come from a key we can see. */
  doc.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !dialog.open) return;
    event.preventDefault();
    event.stopPropagation();
    if (!picker.hidden) {
      picker.hidden = true;
      languageToggle.setAttribute('aria-expanded', 'false');
      languageToggle.focus();
      return;
    }
    requestClose();
  }, true);
  dialog.addEventListener('cancel', event => {
    // Escape never closes this dialog on its own: the guard decides, and an open picker answers
    // the first Escape itself (its own focus goes back to the trigger).
    event.preventDefault();
    if (!picker.hidden) {
      picker.hidden = true;
      languageToggle.setAttribute('aria-expanded', 'false');
      languageToggle.focus();
      return;
    }
    requestClose();
  });
  // A click outside counts only when the press began outside as well: dragging a text selection
  // out of the panel and releasing it there is not a decision to close.
  let downOutside = false;
  dialog.addEventListener('pointerdown', event => {
    const box = dialog.getBoundingClientRect();
    downOutside = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  });
  dialog.addEventListener('click', event => {
    const box = dialog.getBoundingClientRect();
    const outside = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
    if (downOutside && outside) requestClose();
    downOutside = false;
  });
  // Best effort and honestly described as such: the browser's own prompt cannot be styled or
  // cancelled by an animation, and Diana's spec says so rather than claiming otherwise.
  const beforeUnload = event => {
    if (!open || !dirty()) return;
    event.preventDefault();
    event.returnValue = '';
  };
  win.addEventListener?.('beforeunload', beforeUnload);

  // ---- save ---------------------------------------------------------------------------------
  discardButton.onclick = () => {
    draft = clone(stored);
    attempts = 0;
    lastAttempt = -Infinity;
    clearTimeout(flashTimer);
    flashTimer = null;
    dialog.classList.remove('es-attend');
    applyTheme(stored.theme);
    finish(COPY.announce.discarded);
  };
  saveButton.onclick = async () => {
    if (busy) return;
    const wrong = wrongGit();
    if (wrong) { setStatus(COPY.git.incomplete); announce(COPY.git.incomplete); wrong.focus(); return; }
    busy = true;
    dialog.setAttribute('aria-busy', 'true');
    setStatus(COPY.status.saving);
    saveButton.textContent = COPY.status.savingButton;
    body.inert = true;
    paintActions();
    let sent = clone(draft);
    const preferences = ['navigationStyle', 'mobileNavigationStyle', 'sharedAiCompute', 'errorReports', 'git', 'gitHere'].filter(key => key in draft);
    const patch = Object.fromEntries(preferences.filter(key => !same(draft[key], stored[key])).map(key => [key, draft[key]]));
    if (same({...draft, ...Object.fromEntries(preferences.map(key => [key, stored[key]]))}, stored)) sent = patch;
    else for (const key of preferences) if (!(key in patch)) delete sent[key];
    let answer;
    try { answer = await seam.settingsSave(sent, revision); }
    catch (error) { answer = {ok: false, error: error instanceof AccountError ? error.message : 'The Easter Company account service could not be reached.'}; }
    busy = false;
    dialog.removeAttribute('aria-busy');
    saveButton.textContent = COPY.buttons.save;
    body.inert = false;
    if (answer?.ok && isObject(answer.value) && !answer.value.conflict) {
      // The service's own answer is the only thing that may say "saved": the stored snapshot, the
      // revision the next write will name, and the theme that stays applied all come from it.
      stored = clone(answer.value.settings);
      revision = answer.value.revision;
      draft = clone(stored);
      touched = false;
      attempts = 0;
      lastAttempt = -Infinity;
      dialog.classList.remove('es-attend');
      applyTheme(stored.theme);
      finish(COPY.announce.saved);
      return;
    }
    // NOT SAVED, and it says so. A conflict means another surface moved the document on: the
    // document it holds now becomes the snapshot (so Retry compares against the truth), and the
    // revision it reports is the one the retry will replace - which is what makes pressing Save
    // Changes again an explicit choice to overwrite rather than a silent one.
    if (answer?.ok && isObject(answer.value) && answer.value.conflict) {
      stored = clone(answer.value.settings);
      revision = answer.value.revision;
      if (sent.version === undefined) {
        draft = {...clone(stored), ...sent};
        render();
      }
    }
    paintActions();
    // A stale snapshot is a different fact from a failed save - another surface moved the document
    // on and nothing was written - so a host that can tell them apart supplies the sentence for it
    // (`seam.copy.conflict`) and the panel says that; with no such copy the two read the same, which
    // is what this site ships.
    const stale = Boolean(answer?.ok && isObject(answer.value) && answer.value.conflict);
    const hostConflict = stale ? host.said('conflict') : null;
    const sentence = hostConflict || COPY.status.failed;
    setStatus(sentence);
    announce(sentence);
    try { saveButton.focus(); } catch { /* focus is a courtesy; the sentence is the message */ }
  };

  // ---- open ---------------------------------------------------------------------------------
  const readSettings = async () => {
    const sequence = ++readSequence;
    let answered = false;
    try {
      const answer = await seam.settingsRead();
      if (sequence !== readSequence) return;
      if (answer?.ok && isObject(answer.value)) {
        answered = true;
        stored = clone(answer.value.settings);
        revision = answer.value.revision;
        // A draft the player has already edited is never overwritten by the answer that arrives
        // behind it: what the read does in that case is make the snapshot honest.
        if (!touched) {
          draft = clone(stored);
          applyTheme(draft.theme);
          render();
        } else {
          paintActions();
          setStatus(dirty() ? COPY.status.dirty : COPY.status.clean);
        }
      }
    } catch { /* an unreadable read leaves the panel on the defaults it opened with */ }
    // A host whose read can fail behind a signed-in page supplies the sentence for it: a panel of
    // defaults with nothing said is the failure this hook exists for, and it says nothing at all
    // here otherwise because this site's read cannot fail that way. Nothing else changes: the
    // stored language is kept, the draft is untouched, and Save stays available.
    const readFailed = host.said('readFailed');
    if (!answered && sequence === readSequence && readFailed) {
      setStatus(readFailed);
      announce(readFailed);
    }
  };
  const show = invoker => {
    if (invoker) opener = invoker;
    open = true;
    touched = false;
    attempts = 0;
    lastAttempt = -Infinity;
    clearTimeout(flashTimer);
    flashTimer = null;
    dialog.classList.remove('es-attend');
    picker.hidden = true;
    languageToggle.setAttribute('aria-expanded', 'false');
    searchInput.value = '';
    draft = clone(stored);
    applyTheme(draft.theme);
    paintTheme();
    paintChat();
    paintGit();
    paintActions();
    setStatus(dirty() ? COPY.status.dirty : COPY.status.clean);
    renderLanguages();
    if (!dialog.open) dialog.showModal();
    // Initial focus is the heading, so a screen reader reads the panel's name and purpose before
    // its first control, and a typist's first Tab is the close button.
    try { title.focus(); } catch { /* no focus ring is not a failure */ }
    void readSettings();
    shownKey = null;
    paintPrivacy();
    void readPrivacy();
    if (catalogueState !== 'ready') void loadCatalogue().then(() => renderLanguages());
    return api;
  };
  const api = {
    dialog,
    open: show,
    close: () => { if (dialog.open) finish(''); },
    isOpen: () => dialog.open,
    // The tests read these rather than reaching into the closes: what they assert is the state the
    // component believes it is in, and the document it would send.
    snapshot: () => ({stored: clone(stored), draft: clone(draft), revision, attempts, busy}),
    copy: COPY
  };
  return api;
}
