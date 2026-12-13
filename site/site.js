import { run, defaults } from './harbour-model.mjs';

const $ = id => document.getElementById(id);
const format = value => value.toLocaleString('en-NZ');
const shift = $('shift');
const restricted = $('restricted');
const replay = $('replay');
let counts;
const params = new URLSearchParams(location.search);
const requested = Number(params.get('shift') ?? NaN);
shift.value = requested >= 0 && requested <= +shift.max && Number.isInteger(requested / +shift.step)
  ? requested : defaults.shift;
restricted.checked = params.get('bridge') === 'restricted';

function render() {
  const setup = { shift: shift.valueAsNumber, event: Number(restricted.checked) };
  $('percent').value = shift.value + '%';
  shift.setAttribute('aria-valuetext', $('percent').value);
  shift.style.setProperty('--progress', (setup.shift / shift.max * 100) + '%');
  const road = run(2, setup);
  const bus = run(3, setup);
  counts = [road.people - road.onTime, bus.people - bus.onTime].join(',');
  const expected = new URLSearchParams(location.search).get('late');
  replay.hidden = expected === null;
  if (!replay.hidden) {
    replay.classList.toggle('mismatch', expected !== counts);
    replay.textContent = expected === counts ? 'Re-run matches both shared counts.'
      : 'Shared counts differ. Showing the local calculation.';
  }
  const difference = bus.onTime - road.onTime;
  const maxLate = Math.max(road.people - road.onTime, bus.people - bus.onTime, 1);
  for (const [id, result] of [['road', road], ['bus', bus]]) {
    const late = result.people - result.onTime;
    $(id).textContent = format(late);
    $(id + '-bar').style.width = (late / maxLate * 100) + '%';
  }
  const winner = difference > 0 ? 'Bus' : 'Road';
  $('lead').textContent = difference ? winner + ' tunnel wins by ' + format(Math.abs(difference)) : 'Both tunnels tie';
  $('detail').textContent = format(Math.max(bus.onTime, road.onTime)) + ' people arrive on time' +
    (difference ? '.' : ' either way.');
  $('lab').hidden = false;
}

function settingsURL() {
  // Build an allowlisted URL so unrelated query parameters never travel with a link.
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('shift', shift.value);
  if (restricted.checked) url.searchParams.set('bridge', 'restricted');
  return url;
}

function change() {
  history.replaceState(null, '', settingsURL());
  render();
}

shift.oninput = restricted.onchange = change;
$('reset').onclick = () => {
  shift.value = defaults.shift;
  restricted.checked = false;
  change();
};
render();
window.addEventListener('pageshow', render);
if (params.has('late') && !location.hash) {
  $('lab').scrollIntoView({block:'center'});
}

for (const button of document.querySelectorAll('[data-dialog]')) {
  button.onclick = () => $(button.dataset.dialog).showModal();
}
for (const button of document.querySelectorAll('.close')) {
  button.onclick = () => button.closest('dialog').close();
}

const link = $('share-link');
$('share').onclick = () => {
  const url = settingsURL();
  url.searchParams.set('late', counts);
  link.value = url.href;
  $('summary').textContent = $('lead').textContent + ' with ' + shift.value + '% switching to buses and ' +
    (restricted.checked ? 'a restricted bridge.' : 'normal bridge capacity.');
  $('feedback').textContent = '';
  $('sharing').showModal();
};
link.onclick = () => link.select();
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(link.value);
    $('feedback').textContent = 'Link copied.';
  } catch {
    link.focus();
    link.select();
    $('feedback').textContent = 'Copy the selected link.';
  }
};

// Load the self-contained WebGL scene only on demand. Closing it releases the renderer.
const city = $('city');
$('explore').onclick = () => {
  const frame = document.createElement('iframe');
  frame.title = 'Interactive Auckland harbour model';
  frame.src = './auckland.html';
  frame.onload = () => {
    const doc = frame.contentDocument;
    const slider = doc.getElementById('shift');
    const stress = doc.getElementById('stress');
    if (!slider || !stress) return;
    slider.value = shift.value;
    stress.selectedIndex = Number(restricted.checked);
    slider.dispatchEvent(new Event('input'));
  };
  city.append(frame);
  city.showModal();
};
city.onclose = () => city.querySelector('iframe')?.remove();
