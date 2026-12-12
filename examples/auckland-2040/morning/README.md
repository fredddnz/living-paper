# The Harbour Pulse

What would it take for a bus tunnel and a ferry service to rival a road tunnel by 9am? This 25-second vertical film follows two GPT-6.3 Astra responses through a small, deterministic experiment on a stylised North Shore crossing. The experiment has no live control or operational traffic data.

## Replay the two decisions

1. [First prompt](prompt.txt) and [reply](answer.json). The model selected a dedicated bus tunnel from three options. It also picked 5% from three lower uptake settings and predicted a road bypass would score higher there.
2. [Follow-up prompt](open-prompt.txt) and [reply](vision.json). Given the scores, a choice of tunnels and bounded service options, it proposed an electric bus tunnel between Akoranga and Wynyard Quarter and timed Takapuna to Bayswater feeder buses connecting to downtown ferries. It named this combination The Harbour Pulse.
3. [Local simulation](../src/model.mjs) and [replay checks](verify.mjs). Only the prompts and replies came from model calls. All scores come from the queue simulation. The four-option decision tree in the demo is separate. No LLM call is made during a replay.

Of 14,000 fictional people joining queues from 07:30 to 08:30, the table counts those arriving by 09:00. Each shift is a separate share of the original city-bound solo drivers, rounded by minute. Through drivers are excluded from both shifts.

| Bus uptake | Additional ferry uptake | Bus tunnel alone | Combined | Road tunnel | Combined minus road |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 25% | 12% | 13,886 | 14,000 | 13,842 | +158 |
| 5% | 0% | 13,209 | 13,323 | 13,842 | −519 |
| 5% | 6% | 13,209 | 13,582 | 13,842 | −260 |
| 5% | 12% | 13,209 | 13,834 | 13,842 | −8 |
| 5% | 13% | 13,209 | 13,876 | 13,842 | +34 |

In the paired case, 260 ferry seats are offered every 10 minutes instead of every 15. Timed connections reduce assumed ferry trip time from 23 to 18 minutes. This benefits existing passengers even at zero additional uptake. At 5% bus and 12% ferry uptake, 604 more people take ferries. Up to six spare 65-seat buses can be dispatched at five-minute checks above a queue of 180. None were needed in this run.

The scores depend on assumed behaviour and service levels. The model assigns no cost to extra vessels or tunnelling, has no separate feeder queue, and does not evaluate geography, buildability, individual routes, missed connections or behaviour change. The existing [801 bus connection](https://at.govt.nz/bus-train-ferry/ferry-services/bus-connections/) provides local context. The express timing, capacity and uptake in the test are hypothetical. The camera paths and vehicle movements illustrate the concept.

## Run from examples/auckland-2040

For the numeric experiment only, use Node 22 or later and run `node morning/verify.mjs`. It checks 251 bus uptake settings and 32 combined settings and writes sensitivity.csv and pulse.csv to out/morning. For local interaction, use the [standalone file](../Auckland2040.html), click “Replay the 5% bus test” and try moving the ferry slider to 13%.

For a new export, install the dependencies from the parent README, build the page and use Chrome with WebGL 2, Python with NumPy and FFmpeg with libx264. In a fresh PowerShell session run

```powershell
npm run build
$env:PULSE='1'
node tools/render.mjs 0:750 1080 1920
python morning/music.py
ffmpeg -framerate 30 -i out/pulse/frames/%04d.jpg -i out/pulse/score.wav -c:v libx264 -pix_fmt yuv420p -crf 16 -preset fast -af volume=-1.8dB -c:a aac -b:a 224k -movflags +faststart -t 25 out/pulse/Auckland-Rush-25-s.mp4
```

For the shorter first experiment use a fresh session with `$env:RUSH_FOLDER='1'`, frames 0:450, out/morning instead of out/pulse and 15 seconds. The HTML replays are silent. The original synthesised soundtrack is generated locally for both MP4 edits. Retain the map attribution in the film and the [data and licence notes](../README.md).
