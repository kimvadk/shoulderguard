# ShoulderGuard

A web page that hides your private note when someone looks over your shoulder, when you step away, or when someone else takes your seat. Video is processed in your browser and never leaves your computer.

## How it works

1. Press **Start camera** and allow camera access.
2. Put your face inside the oval. **This is me** becomes active when exactly one face is in the oval at a suitable distance.
3. The page takes 5 scans of your face.
4. Type or paste your note. The status shows **Protected** while it is visible and **Hidden** when it is not.

The note is hidden when:

- someone else looks at the screen for about half a second (it comes back about a second after they look away);
- you are not in the frame, or the page cannot confirm that the person there is you;
- the camera stops or its picture freezes;
- your face is being scanned.

While hidden, the note's text is removed from the text field and gray bars with the reason are shown instead. The text returns when the note is shown again.

The main screen also has a small camera view with face frames, a peek report (how many times someone peeked and for how many seconds), **Scan my face again**, and **Debug** with the technical numbers.

The note and the face fingerprint are kept only in page memory. Both are gone after a reload.

## Under the hood

- [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) finds up to 4 faces. Where each person is looking is estimated from head rotation and eye direction.
- [face-api](https://github.com/vladmandic/face-api) recognizes you.

## How to run

You need Python 3, a webcam, a modern browser and an internet connection (libraries, models and fonts are downloaded from the internet).

```
python serve.py
```

Then open http://localhost:8000.

Detection thresholds, timings and the oval settings are in [`config.js`](config.js).

## Limitations

This is a demo, not a security product.

- A photo or video of you will be accepted as you. There is no liveness check.
- People who look alike, such as relatives, may pass as you.
- Gaze estimation is approximate. Glasses, poor light and distance make it worse.
- People the camera cannot see (too far away, in the dark, outside the frame) go unnoticed.
- If someone takes your place instantly, the note may stay visible for about half a second.
- You may not be recognized in profile, with a mask or in bad light. The note then stays hidden.
- The hidden text is still in the page's memory, so someone with developer tools and access to your computer could recover it.
- It only protects the note on this page, not the rest of your screen.
