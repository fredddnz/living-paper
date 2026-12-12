// Synthetic morning trip cohorts. All times are minutes after 07:30.
export const names = ['Base case', 'Better connections', 'Road tunnel', 'Bus tunnel'];
export const defaults = { demand: 14000, shift: 25, event: 0, adaptive: true };
export function run(plan, setup = {}) {
  const { demand: N, shift, event, adaptive } = { ...defaults, ...setup };
  const { pulse = null } = setup;
  if (
    pulse &&
    (plan !== 3 ||
      pulse.tunnel !== 'bus' ||
      pulse.extraFerryShare + shift > 100 ||
      pulse.extraFerryShare < 0 ||
      ![10, 15].includes(pulse.ferryHeadway))
  )
    throw new Error('Invalid paired scenario');
  const queues = [[], [], [], []],
    loads = [0, 0, 0, 0],
    arrivals = [],
    snap = [];
  let remaining = N,
    extra = 0,
    pass = 0,
    wait = 0,
    missed = 0;
  // Every option receives exactly the same trips. Of all people, 60% drive solo,
  // 32% use buses and 8% use ferries. 40% of drivers are through travellers.
  function add(t, n, m) {
    if (n) {
      queues[m].push([t, n]);
      loads[m] += n;
    }
  }
  function serve(m, cap, t, trip) {
    while (cap > 0 && queues[m].length) {
      const g = queues[m][0],
        n = Math.min(cap, g[1]);
      g[1] -= n;
      cap -= n;
      loads[m] -= n;
      remaining -= n;
      wait += n * (t - g[0]);
      arrivals.push([t + trip, n, t - g[0] + trip, m]);
      if (t + trip <= 90) pass += n;
      if (!g[1]) queues[m].shift();
    }
  }
  let used = [0, 0, 0, 0],
    previous = 0;
  for (let t = 0; t < 480 && (remaining || t < 60); t++) {
    if (t < 60) {
      const total = Math.round(
        N * ((t + 1) / 60 - (0.42 * Math.sin(((t + 1) * Math.PI) / 30)) / (2 * Math.PI)),
      );
      const n = total - previous;
      previous = total;
      const d = Math.round(0.6 * n),
        f = Math.round(0.08 * n),
        b = n - d - f;
      const through = Math.round(0.4 * d);
      const move = plan === 3 ? Math.round(((d - through) * shift) / 100) : 0;
      const bypass = plan === 2 ? through : 0;
      const feeder = pulse ? Math.round(((d - through) * pulse.extraFerryShare) / 100) : 0;
      const divert = event === 2 && t >= 15 && t < 45;
      if (divert) missed += f + feeder;
      add(t, d - bypass - move - feeder, 0);
      add(t, b + move + (divert ? f + feeder : 0), 1);
      add(t, divert ? 0 : f + feeder, 2);
      add(t, bypass, 3);
    }
    if (event === 2 && t === 15) {
      for (const [at, n] of queues[2]) {
        queues[1].push([at, n]);
        loads[1] += n;
        missed += n;
      }
      queues[1].sort((a, b) => a[0] - b[0]);
      queues[2] = [];
      loads[2] = 0;
    }
    // One spare bus at five-minute decision points, at most six in the hour.
    let reserve = 0;
    if (plan && t < 60 && t % 5 === 0 && extra < (pulse?.reserveBuses ?? 6)) {
      if (adaptive ? loads[1] > 180 : t % 10 === 0) {
        reserve = 65;
        extra++;
      }
    }
    const disruption = event === 1 && t >= 15 && t < 45;
    const road = disruption ? 64 : 120;
    const bus = plan === 3 ? 110 : disruption ? 43 : 72;
    const last = plan === 3 ? 19 : plan === 1 ? 23 : 28;
    const old = remaining;
    serve(0, road, t, 26);
    serve(1, bus + reserve, t, last);
    serve(
      2,
      t % (pulse?.ferryHeadway ?? 15) === 0 && !(event === 2 && t >= 15 && t < 45) ? 260 : 0,
      t,
      plan === 1 || pulse?.timedFerry ? 18 : 23,
    );
    serve(3, 52, t, 24);
    snap.push({ minute: t, q: [...loads], served: old - remaining, extra });
  }
  if (remaining !== 0) throw Error('Horizon too short');
  let duration = 0,
    tail = 0,
    cum = 0;
  for (const [at, n, mins, m] of arrivals.sort((a, b) => a[2] - b[2])) {
    used[m] += n;
    duration += n * mins;
    cum += n;
    if (cum >= Math.ceil(0.95 * N) && !tail) tail = mins;
  }
  return {
    plan,
    people: N,
    onTime: pass,
    mean: duration / N,
    p95: tail,
    queue: wait / N,
    used,
    extra,
    missed,
    snap,
    arrivals,
  };
}
export const compare = (setup) => names.map((_, i) => run(i, setup));
