# ShoulderGuard

A web page that hides your private note when someone looks over your shoulder, when you step away, or when someone else takes your seat. Video is processed in your browser and never leaves your computer.

## What it does

- Finds up to 4 faces with [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker).
- Estimates where each person is looking from head rotation and eye direction.
- Recognizes you with [face-api](https://github.com/vladmandic/face-api) after you press **This is me**. The face fingerprint stays in page memory and is gone after a reload.
- Blurs the note when a stranger looks at the screen, you are not in view, or the camera stops.
- Counts how many times someone peeked and for how long.

## How to run

You need Python 3, a webcam, a modern browser and an internet connection (the libraries and models are downloaded on page load).

```
python serve.py
```

Then open http://localhost:8000.

All thresholds are in [`config.js`](config.js).

## Limitations

This is a demo, not a security product.

- A photo or video of you will be accepted as you. There is no liveness check.
- People who look alike, such as relatives, may pass as you.
- Gaze estimation is approximate. Glasses, poor light and distance make it worse.
- People the camera cannot see (too far away, in the dark, outside the frame) go unnoticed.
- If someone takes your place instantly, the note may stay visible for about half a second.
- You may not be recognized in profile, with a mask or in bad light. The note then stays hidden.
- It only protects the note on this page, not the rest of your screen.
