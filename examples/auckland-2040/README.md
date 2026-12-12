# What if AI controlled Auckland?

An interactive Three.js model of Waitematā Harbour, a synthetic morning rush experiment and a 25-second film rendered from the same scene. This is an independent design exercise about model decisions. It has no connection to live infrastructure.

**[Download the standalone demo](./Auckland2040.html)** using GitHub’s Download raw file button. Save the file with its .html extension and open it in Chrome with WebGL 2. No account, key or network access is required. Drag the harbour, zoom, select a crossing or play the silent 25-second replay. The vertical MP4 has an additional locally synthesised soundtrack.

[The Harbour Pulse](morning/README.md) includes both GPT-6.3 Astra prompts and replies, the 25-second film instructions and a fifth scenario. Select **Replay the 5% bus test**, then move additional ferry uptake from 12% to 13% to see the result change.

## Try to change the answer

1. At 14,000 people, 25% city driver uptake and normal capacity, the bus tunnel wins by 44 on-time arrivals over the road tunnel.
2. Reduce uptake to 15%. The bus tunnel falls to 13,636 arrivals by 09:00. The road tunnel stays at 13,842.
3. Reset, then restrict bridge capacity for half an hour. The road tunnel wins by 781 on-time arrivals. The bus tunnel still has a shorter average journey in this experiment. Which objective would you use?
4. Switch off queue-based dispatch, change the number of commuters or suspend ferries. Export the four rows to CSV. The decision tree can be wrong. Compare its choice to the replay.

| Conditions | Reference | Connections | Road tunnel | Bus tunnel |
| --- | ---: | ---: | ---: | ---: |
| Normal | 12,785 | 12,990 | 13,842 | 13,886 |
| Bridge restricted | 10,235 | 10,985 | 13,157 | 12,376 |
| Ferry suspended | 11,997 | 12,747 | 13,239 | 14,000 |

Numbers count people arriving by 09:00. They are synthetic, sensitive to assumed capacities and trip times, and unsuitable for an infrastructure decision. A change in the highest-scoring design under stress shows different exposure to disruption. It does not mean that a city could change its physical infrastructure during an incident.

## What the model does

[Simulation](src/model.mjs) · [Training](tools/fit.mjs) · [Tests](tools/test.mjs)

One-minute FIFO queues, one direction. The common arrival curve is a cosine-modulated 60-minute peak from 07:30. Rounded cohorts are approximately 60% solo drivers, 32% people on buses and 8% ferry passengers. Of drivers, 40% have onward trips beyond the city. A job is on time if service minute plus its fixed onward duration is at most 90. Each queue serves before the next minute. Assumptions are illustrative and deliberately editable.

* The reference serves 120 drivers and 72 bus riders per minute plus 260 ferry passengers every 15 minutes. Travel after boarding takes 26, 28 and 23 minutes respectively.
* A reduces the bus and ferry durations by five minutes through better connections.
* B directs through drivers to a separate queue with 52 places per minute and a 24-minute journey.
* C diverts the chosen share of city drivers into the bus queue with 110 places per minute and a 19-minute journey.
* A, B and C also have up to six extra 65-seat buses. At five-minute checks in the first hour one can run if the bus queue exceeds 180 people. The alternative sends one every ten minutes. The reference has no extra buses.
* At 07:45–08:15 the bridge stress case cuts vehicle and ordinary bus rates to 64 and 43. Separate tunnels are unaffected. A ferry interruption moves waiting passengers and new arrivals to buses. CSV event codes 0, 1 and 2 follow the order of the results table.
* The AI is a local classification tree trained to choose the highest on-time count across these four options with the first plan winning exact training ties. Its inputs are demand, event, uptake and dispatch policy. All four scores are also calculated directly so a user can challenge the recommendation. The per-minute dispatch itself uses explicit rules.
* Training grid: 8,000–22,000 in 500-person steps, uptake 0–60% in 5-point steps, three events and two dispatch policies. Testing uses the midpoints of both continuous inputs. The tree chose an optimal plan in 1,952 of 2,016 held-out synthetic cases, counting ties. Largest shortfall was 243 people. The original film used two training-grid examples. The new 25-second film evaluates the model proposals directly. This measures interpolation in one simulator only.
* The simulation omits junction spillback, transfers beyond fixed times, emissions, distributional impacts, construction costs, land and geology. Validate against observed counts, OD and travel times on separate days before drawing local conclusions. [Auckland Transport data](https://at.govt.nz/about-us/at-data-sources/) and the [government crossing study](https://www.transport.govt.nz/area-of-interest/auckland/waitemata-harbour-connections) are context only.

## Build

Use Node 22 or newer and npm. Run from this folder.

```sh
npm ci
npm test
npm run train
npm run build
npm run smoke
```

The build creates out/Auckland2040.html. The smoke check uses local Chrome on Windows. Both Chrome tools accept a CHROME environment variable pointing to the browser executable. The render tool opens a temporary offline profile with a loopback-only frame receiver. Keep out/ local. For the original cut use Python 3 with NumPy, FFmpeg with libx264 and Chrome with WebGL 2.

```sh
ORIGINAL_FILM=1 node tools/render.mjs 0:450 1080 1920
python tools/score.py
ffmpeg -framerate 30 -i out/frames/%04d.jpg -i out/score.wav -c:v libx264 -pix_fmt yuv420p -crf 16 -preset fast -af volume=-2.5dB -c:a aac -b:a 224k -movflags +faststart -t 15 out/Auckland2040-LinkedIn.mp4
```

## Map and visual scope

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), via [OpenMapTiles](https://openmaptiles.org/) and [OpenFreeMap](https://openfreemap.org/). The adapted [harbour dataset](src/harbour.json) is offered under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The same JSON is extractable from the offline demo under Model & limitations. Data attribution must travel with it.

Tiles used: https://tiles.openfreemap.org/planet/20261122_124456_pt/14/{x}/{y}.pbf for x 16143–16146 and y 9996–9999. The derived data is already included. To repeat the optional extraction, place those OSM vector tiles in data/ as x-y.pbf and run node tools/map.mjs. Local metres approximate Web Mercator at 36.83° S with the origin at tile (16145,9997). The extractor rounds coordinates, filters small features, drops holes in building footprints and assigns illustrative low-rise heights. The renderer uses stylised flat ground, extra height near the CBD, procedural windows, a custom Sky Tower, a custom truss bridge, illustrative ferry and tunnel routes, and a separate 3D section at a different scale. Cars illustrate relative queue pressure at 08:00. They do not trace simulated individual trajectories. The Three.js MIT notice is embedded in the HTML.
