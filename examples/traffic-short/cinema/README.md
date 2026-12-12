# Open the shortcut?

A 12-second vertical short about the Braess paradox. Two AI-generated driving shots show the same fictional harbour bridge. A moving gauge turns two saved model predictions into a decision rule.

| Time | What changes | Closed → open |
| --- | --- | --- |
| 0–4 s | A yellow coupe brakes in heavy traffic. 4,000 drivers. | 65 → 80 min |
| 4–8 s | Half as many drivers use the same network. | 55 → 40 min |
| 8–12 s | The needle sweeps between open and close, then settles at 3,000. | 60 → 60 min |

The traffic times come from the [Living Paper experiment](../../../public/core/templates.js). The skyline is inspired by Auckland. The road, vehicles and sound effects are illustrative. No real traffic data was used.

## Check the result

Run `node check.mjs` from this directory with Node 22 or newer. No dependencies, API calls or footage are needed. The [parent verifier](../verify.mjs) checks the saved rules for GPT-6.3 Astra and GPT-6.2 Astra across 40 traffic volumes, then this check compares the three cases against the data used by the film. Each model answered the [same prompt](../prompt.txt) once. Both produced the same threshold in this experiment.

## Render with your own footage

The media stays local. To recreate the edit, supply two four-second vertical clips at 30 fps with environmental audio. See [shot prompts](shots.json) for the generation settings. The results vary between generations. The scripts never start a generation or spend credits.

1. Put a jammed bridge shot in `public/pilot.mp4` and a tracking shot in `public/speed.mp4`. Create the public directory if necessary. The original shots were 720 × 1280 and 480 × 854.
2. Run `npm ci` in this directory. Install NumPy for Python 3 and run `python sound.py` to synthesize the two stereo effects tracks locally.
3. Run `npm run render` to produce `film-vertical.mp4`. Remotion may download a browser on first use. The Windows alternative is `node check.mjs` followed by `./render.ps1` in PowerShell with Chrome and ffprobe installed. Set `VIDEO_BIN` to the folder containing ffprobe if needed. Use `./render.ps1 -Mode Pilot` for the four-second opening.
4. Check the final H.264 video for 360 frames at 1080 × 1920, 30 fps and stereo audio. The source clips are upscaled. Adjust the volume of replacement clips in `src/index.jsx` to match the mix.

[Back to the experiment and model responses](../README.md)
