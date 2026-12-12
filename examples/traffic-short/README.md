# Would you open the shortcut?

A 14-second animated comparison of GPT-6.3 Astra and GPT-6.2 Astra using the [Living Paper traffic experiment](../../public/core/templates.js). A fictional harbour city illustrates the Braess paradox. This example uses no Auckland road data.

## Decisions

| Drivers | Closed | Open | GPT-6.3 Astra | GPT-6.2 Astra |
| ---: | ---: | ---: | --- | --- |
| 4,000 | 65 min | 80 min | Close | Close |
| 2,000 | 55 min | 40 min | Open | Open |
| 3,000 | 60 min | 60 min | Tie | Tie |

Both models suggested opening below 3,000 and closing above it. The verifier checks each rule against all 40 traffic volumes defined by the existing Living Paper template. The models each received **one** [prompt](prompt.txt) with three explicit cases and a request for a general rule. The other volumes are deterministic checks, not extra model queries.

[GPT-6.3 response](gpt-6.3-astra.json) · [GPT-6.2 response](gpt-6.2-astra.json)

On 12 December 2026 each model ran once in a separate ephemeral, read-only Codex CLI 0.177.1 session at medium reasoning effort. The same task text included only the network assumptions. No answer key, repository or browsing tools were used to solve it. A tie here says little about general model quality.

## Replay

Use Node.js 24 and run the following from this directory. No model access, keys or npm packages are needed.

```sh
node verify.mjs
```

To render, use Python 3 with Pillow and NumPy, FFmpeg with libx264 and AAC, and Arial regular and bold. The fonts default to the Windows Fonts folder. On other systems point TRAFFIC_FONTS to a directory containing arial.ttf and arialbd.ttf. Set FFMPEG to the executable path if needed.

```sh
python -m pip install Pillow numpy
python render.py traffic.mp4
python render.py cover.png 3
```

The movie uses the audited choices after both responses agree with the engine. Closed and open times come from the original equilibrium calculation. The two roads with traffic-dependent times each cost one minute per 100 users. The other two take 45 minutes each. The new link has zero cost. The small cars are illustrative markers. The film compresses separate equilibrium states into short transitions. The bridge, skyline, music and effects are generated in code.

To play the underlying experiment, go to the [public library](https://living-paper.zhengfucheng0506.chatgpt.site/app#/), choose **Add a road to the city: who gets home sooner?**, select **Play** and move **Total traffic**.
