# Living Paper · WX0015 football experiment

**Can a straight line beat the football repair model?** A reader can predict the missing ball position, compare two methods with the human annotation and publish a finding that another person can test on a different video.

## Open the work

Extract the ZIP into a folder. In that folder, run `node server.mjs` and open [the football experiment](http://127.0.0.1:4173/#/football). Node.js 24 was tested. The app has no runtime package dependencies. The server listens on this computer's loopback address. Stop it with Ctrl+C. To change the port, run `node server.mjs --port 4190` and open the same route on port 4190.

## Play, publish and repeat

1. At **Open the footage on this computer**, choose your separately held `SNGS-021.wxclip`. Play the seconds around frame 208, pick a method or click on the image to guess a point, then choose **Show result**. Try frame 481 under the same rule. The numeric panel gives the original frame ID, both predictions, their errors and the reference center.
2. Test a condition across the clip. The default counts every eligible natural gap of 1–3 missing frames and asks whether straight-line interpolation wins on at least one gap. Publish an observation and conjecture under your name. Use **Export signed work** to pass it on. The Library's **Create a football challenge** entry also lets another author publish a new work from a compatible case.
3. In a fresh browser profile, open [Library](http://127.0.0.1:4173/), import the reader's finding and choose **Open this work**. Bind SNGS-021 and select **Re-run the original finding**. Bind SNGS-117 next, describe how you chose it, and lock the rule and target before revealing the result. Run, sign and export the retest.
4. A recipient can import the exported retest and choose **Inspect and recheck the target clip**. Supply their own SNGS-117 and select **Recompute and compare with the signed retest**. Browser storage and local evidence stay on that computer. Byline attribution is self-declared.

## Inspect the released records

| In the works folder | What you receive |
| --- | --- |
| `01-author-work.lpaper.json` | The edition opened by the home page |
| `02-reader-finding.lpaper.json` | The line wins on SNGS-021 at frame 208. Its new conjecture concerns other clips. |
| `03-independent-replay.lpaper.json` | Independent recomputation of the original clip |
| `04-cross-video-not-reproduced.lpaper.json` | The locked conjecture did not reproduce on SNGS-117. Scoring all 12 eligible gaps gave 3 Full wins and 9 ties. |
| `05-post-hoc-positive.lpaper.json` | A sibling retest on SNGS-118 did find a line-winning gap. Its selection after inspecting results is recorded. |

The included editions were issued through the English app with automated test bylines. The browser verifies the records and their ancestry. Independent numerical verification requires matching local source material. The paper panel identifies the corrected manuscript and preserves its original YOLO26s comparison. This work re-scores archived coordinates and adds a time-linear opponent.

## Bind your own licensed inputs

Keep match footage, source labels, coordinate tables and prepared case files outside the served `public` and `samples` directories. Each recipient supplies their own matching evidence. The release contains the app, records and source code. The scoring program is `public/core/wx0015-natural-gaps-v1.js`.

With compatible source files, use the included `cases/wx0015/prepare_case.py`. Run the following as one line, substituting your own paths. Python 3.10+ and OpenCV are needed to prepare MP4 inputs. Playing a prepared file only requires the browser and the local app.

```text
python cases/wx0015/prepare_case.py --clip MY-CLIP --split independent --media match.mp4 --labels Labels-GameState.json --reference reference.csv --raw detections.csv --full full.csv --out private-cases
```

A numbered JPEG directory starting at `000001.jpg` can replace the constant-frame-rate MP4. The reference CSV uses `source_key,frame_idx,image_id,gt_x_center,gt_y_center`. Both prediction tables use `source_key,frame_idx,x,y`. Empty paired coordinates are explicit omissions. Raw labels supply per-frame identities, dimensions, ball boxes and ball track IDs in the compatible SoccerNet Game State format. The filename alone cannot identify matching evidence. Digests bind each source role and the prepared case.
