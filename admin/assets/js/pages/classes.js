/* EMS admin - classes and groups page */
const AJAX_URL = EMS.base + '/admin/ajax/classes';
const NAMES    = EMS.page.names; // [{num, name}] from Play to Class 12
const NO_GROUPS = 999;
let data = { classes: [], groups: [], group_from: NO_GROUPS };

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const many = (n, one) => n + ' ' + one + (parseInt(n) === 1 ? '' : 's');
const val = id => (document.getElementById(id)?.value || '').trim();

async function ajax(fields) {
  const fd = new FormData();
  fd.append('csrf_token', document.getElementById('csrfToken').value);
  Object.entries(fields).forEach(([k, v]) => fd.append(k, v));
  try { return await (await fetch(AJAX_URL, { method: 'POST', body: fd })).json(); }
  catch (e) { return { ok: false, msg: 'Please check your internet and try again.' }; }
}

/* Sends a change and shows the new lists. */
async function send(fields) {
  const res = await ajax(fields);
  if (!res.ok) { showToast('danger', 'Not Saved', res.msg); render(); return; }
  data = res; EMS.groupFrom = res.group_from;
  render();
  showToast('success', 'Saved', res.msg);
}

async function load() {
  const res = await ajax({ action: 'fetch' });
  if (!res.ok) { EMS.failed(document.getElementById('classList'), res.msg, load); return; }
  data = res;
  render();
}

// ── Lists ────────────────────────────────────────────────────────
function row(mark, name, sub, used, edit, del) {
  return '<div class="cg-row"><div class="cg-mark">' + mark + '</div>' +
    '<div class="cg-info"><div class="cg-name">' + esc(name) + '</div><div class="cg-sub">' + sub + '</div></div>' +
    '<div class="cg-acts">' +
      '<button class="btn btn-sm btn-outline" onclick="' + edit + '" aria-label="Change the name"><i class="fas fa-pen"></i> <span>Rename</span></button>' +
      '<button class="btn btn-sm btn-danger" onclick="' + del + '" aria-label="Delete"' + (used ? ' disabled title="Can not be deleted. It has ' + esc(used) + '."' : '') + '><i class="fas fa-trash"></i></button>' +
    '</div></div>';
}

function render() {
  document.getElementById('classList').innerHTML = data.classes.map(c =>
    row(EMS.classMark(c.class_num, c.label), c.label,
      many(c.students, 'student') + ' · ' + many(c.subjects, 'subject') + (parseInt(c.class_num) >= data.group_from ? ' · groups' : ''),
      c.used, 'renameClass(' + c.class_id + ')', 'deleteClass(' + c.class_id + ')')
  ).join('') || '<div class="cg-empty">No classes yet. Add the first class of your school.</div>';
  document.getElementById('btnAddClass').disabled = !freeNames().length;

  document.getElementById('groupList').innerHTML = data.groups.map(g =>
    row('<i class="fas fa-tag"></i>', g.group_name, many(g.subjects, 'subject'), g.used, 'renameGroup(' + g.group_id + ')', 'deleteGroup(' + g.group_id + ')')
  ).join('') || '<div class="cg-empty">No groups. Add groups only if students choose Science, Arts or another group.</div>';
  document.getElementById('startWrap').style.display = data.groups.length ? '' : 'none';
  document.getElementById('groupStart').innerHTML = startOptions(data.group_from);
}

const freeNames = () => NAMES.filter(n => !data.classes.some(c => parseInt(c.class_num) === n.num));
/* The school's own names where it has the class. The class in use now is always in the list. */
function startOptions(selected) {
  return NAMES.filter(n => n.num === selected || data.classes.some(c => parseInt(c.class_num) === n.num)).map(n =>
    '<option value="' + n.num + '"' + (n.num === selected ? ' selected' : '') + '>' +
    esc(data.classes.find(c => parseInt(c.class_num) === n.num)?.label || n.name) + '</option>').join('');
}

function form(opt, body, onConfirm) {
  window.openModal({ icon: opt.icon, iconClass: 'icon-info', title: opt.title, body: body, confirmLabel: 'Save', cancelLabel: 'Cancel', onConfirm: onConfirm });
}
const field = (label, id, value, max) =>
  '<div class="form-group"><label class="form-label" for="' + id + '">' + label + '</label><input type="text" id="' + id + '" class="form-control" maxlength="' + max + '" value="' + esc(value) + '" autocomplete="off"></div>';

// ── Classes ──────────────────────────────────────────────────────
function addClass() {
  const free = freeNames(), last = Math.max(...data.classes.map(c => parseInt(c.class_num)), -Infinity);
  const next = free.find(n => n.num > last) || free[free.length - 1];
  form({ icon: 'fa-plus', title: 'Add Class' },
    '<div class="form-group"><label class="form-label" for="cgNum">Class</label><select id="cgNum" class="form-control" onchange="document.getElementById(\'cgLabel\').value = this.selectedOptions[0].text">' +
      free.map(n => '<option value="' + n.num + '"' + (n === next ? ' selected' : '') + '>' + n.name + '</option>').join('') + '</select></div>' +
    field('Name shown everywhere', 'cgLabel', next.name, 20),
    () => send({ action: 'add_class', class_num: val('cgNum'), label: val('cgLabel') }));
}
function renameClass(id) {
  const c = data.classes.find(x => parseInt(x.class_id) === id);
  form({ icon: 'fa-pen', title: 'Rename Class' }, field('Class name', 'cgLabel', c.label, 20),
    () => send({ action: 'rename_class', class_id: id, label: val('cgLabel') }));
}
function deleteClass(id) {
  const c = data.classes.find(x => parseInt(x.class_id) === id);
  remove(c.label, c.subjects, { action: 'delete_class', class_id: id });
}

// ── Groups ───────────────────────────────────────────────────────
function addGroup() {
  const first = !data.groups.length, has9 = data.classes.some(c => parseInt(c.class_num) === 9);
  if (first && !data.classes.length) { showToast('warning', 'Add a Class First', 'Groups belong to classes.'); return; }
  form({ icon: 'fa-plus', title: 'Add Group' },
    field('Group name', 'cgGroup', '', 30) +
    (first ? '<div class="form-group"><label class="form-label" for="cgFrom">Groups start from</label><select id="cgFrom" class="form-control">' +
      startOptions(has9 ? 9 : parseInt(data.classes[data.classes.length - 1].class_num)) + '</select></div>' : ''),
    () => send({ action: 'add_group', group_name: val('cgGroup'), group_from: val('cgFrom') }));
}
function renameGroup(id) {
  const g = data.groups.find(x => parseInt(x.group_id) === id);
  form({ icon: 'fa-pen', title: 'Rename Group' }, field('Group name', 'cgGroup', g.group_name, 30),
    () => send({ action: 'rename_group', group_id: id, group_name: val('cgGroup') }));
}
function deleteGroup(id) {
  const g = data.groups.find(x => parseInt(x.group_id) === id);
  remove(g.group_name, g.subjects, { action: 'delete_group', group_id: id });
}
function saveGroupStart() { send({ action: 'save_group_start', group_from: val('groupStart') }); }

function remove(name, subjects, fields) {
  window.openModal({
    icon: 'fa-trash', iconClass: 'icon-danger', title: 'Delete ' + esc(name) + '?',
    body: parseInt(subjects) ? 'Its ' + many(subjects, 'subject') + ' will be deleted too.' : 'This can not be undone.',
    confirmLabel: 'Yes, Delete', confirmClass: 'btn-danger',
    onConfirm: () => send(fields),
  });
}

document.addEventListener('DOMContentLoaded', load);
