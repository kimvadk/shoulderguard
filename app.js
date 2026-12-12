// Главный файл: камера, поиск лиц и решение, когда прятать заметку.
import { CONFIG } from "./config.js";
import {
  headAngles,
  eyeDirection,
  gazeAngles,
  isLookingAtScreen,
  createBlurTimer,
  createOwnerIdentity,
  similarity,
  averageDescriptor,
  boxDifference,
} from "./logic.js";
import { loadRecognizer } from "./recognizer.js";
import { createPeekReport } from "./report.js";
import * as ui from "./ui.js";

// Библиотека и модель скачиваются из интернета при открытии страницы.
// Само видео обрабатывается только в вашем браузере и никуда не отправляется.
const LIBRARY = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

const video = document.getElementById("video");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");
const startButton = document.getElementById("startButton");
const enrollButton = document.getElementById("enrollButton");
const rescanButton = document.getElementById("rescanButton");

const updateBlur = createBlurTimer(CONFIG);
const owner = createOwnerIdentity(CONFIG);
const updateReport = createPeekReport(CONFIG);

let visibleFaces = []; // лица на последнем кадре (нужны кнопке «Это я»)

// Всё ниже живёт только в памяти страницы и пропадает при её обновлении
let describe = null; // функция узнавания лица
let template = null; // отпечаток лица хозяина
let enrolling = null; // идёт съёмка отпечатка: { samples, deadline }
let checking = false; // сейчас идёт проверка лица
let lastCheckAt = 0;
let lastError = ""; // последняя ошибка распознавания (чтобы показать на экране)
let nextFace = 0; // какое лицо проверять следующим, пока ищем хозяина
let scores = []; // последние результаты проверок: { box, value, time }

async function startCamera() {
  ui.showMessage("Starting the camera… If your browser asks, press “Allow”.", Infinity);
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  video.srcObject = stream;
  // Камера сообщила, что отключилась, — прячем заметку сразу
  for (const event of ["ended", "mute"]) {
    stream.getVideoTracks()[0].addEventListener(event, () => {
      if (describe) watchCamera();
    });
  }
  await video.play();
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
}

// --- Следим, что камера жива ---

// Уменьшенная копия кадра, чтобы замечать, что картинка перестала меняться.
// У живой камеры всегда есть мелкий «шум», поэтому два кадра подряд не совпадают
const probe = document.createElement("canvas");
probe.width = 64;
probe.height = 36;
const probeCtx = probe.getContext("2d", { willReadFrequently: true });
let lastPicture = null;
let pictureChangedAt = 0;
let reconnecting = false;
let lastReconnectAt = 0;

function notePicture(now) {
  probeCtx.drawImage(video, 0, 0, probe.width, probe.height);
  const picture = probeCtx.getImageData(0, 0, probe.width, probe.height).data;
  if (!lastPicture || picture.some((value, i) => value !== lastPicture[i])) pictureChangedAt = now;
  lastPicture = picture;
}

const cameraTrack = () => video.srcObject?.getVideoTracks()[0];

function cameraWorks(now) {
  const track = cameraTrack();
  return (
    track?.readyState === "live" && !track.muted && now - pictureChangedAt <= CONFIG.cameraFrozenMs
  );
}

// Проверка по часам, а не по кадрам: когда камера умирает, кадров больше нет
function watchCamera() {
  const now = performance.now();
  if (cameraWorks(now)) return;
  ui.setProtection("noCamera", CONFIG.blurStrength);
  ui.setButtons(false);
  ui.showMessage("The camera stopped. Check that it’s connected and allowed.", 500);

  // Если камеру отключили совсем, пробуем подключиться снова,
  // чтобы не пришлось обновлять страницу и терять заметку
  if (cameraTrack()?.readyState === "ended" && !reconnecting && now - lastReconnectAt > 3000) {
    reconnecting = true;
    lastReconnectAt = now;
    startCamera()
      .catch((error) => console.error(error))
      .finally(() => (reconnecting = false));
  }
}

async function loadFaceFinder() {
  ui.showMessage("Loading face detection (the first time can take half a minute)…", Infinity);
  const { FaceLandmarker, FilesetResolver } = await import(`${LIBRARY}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${LIBRARY}/wasm`);
  return FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL },
    runningMode: "VIDEO",
    numFaces: CONFIG.maxFaces,
    outputFacialTransformationMatrixes: true,
    outputFaceBlendshapes: true,
  });
}

// Рамка вокруг лица по его точкам. Картинка зеркальная, поэтому x переворачиваем.
function faceBox(points) {
  const xs = points.map((p) => (1 - p.x) * canvas.width);
  const ys = points.map((p) => p.y * canvas.height);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function drawVideo() {
  ctx.save();
  ctx.scale(-1, 1); // зеркально, как в обычном зеркале
  ctx.drawImage(video, -canvas.width, 0, canvas.width, canvas.height);
  ctx.restore();
}

function drawFace(face) {
  const { x, y, width, height } = face.box;
  const color = face.isOwner ? "#00c853" : face.looking ? "#ff1744" : "#ffab00";

  ctx.strokeStyle = color;
  ctx.lineWidth = canvas.width / 160;
  ctx.strokeRect(x, y, width, height);

  // Подписи на видео нужны только в режиме Debug
  if (!ui.isDebugOpen()) return;
  const value = scoreFor(face.box)?.value;
  const label = `${face.name}` + (value != null ? ` ${value.toFixed(2)}` : "");
  const size = Math.round(canvas.width / 20);
  ctx.font = `bold ${size}px sans-serif`;
  const labelY = Math.max(y - size * 1.4, 0);
  ctx.fillStyle = color;
  ctx.fillRect(x, labelY, ctx.measureText(label).width + 12, size * 1.4);
  ctx.fillStyle = "#000";
  ctx.fillText(label, x + 6, labelY + size);
}

function lookingText(face) {
  if (face.eyes.blink > CONFIG.blinkLimit) return "eyes closed";
  return face.looking ? "looking at the screen" : "not looking";
}

// "left 20°" вместо "+20°". Стороны — с точки зрения самого человека.
function side(degrees, plus, minus) {
  const rounded = Math.round(degrees);
  if (rounded === 0) return "center 0°";
  return `${rounded > 0 ? plus : minus} ${Math.abs(rounded)}°`;
}

// Последнее измеренное сходство для лица, которое находится в этом месте
function scoreFor(box) {
  const now = performance.now();
  scores = scores.filter((s) => now - s.time < 2000);
  return scores.findLast((s) => boxDifference(s.box, box, CONFIG) !== Infinity);
}

function scoreText(box) {
  if (!template) return "Similarity: press “This is me” first";
  const score = scoreFor(box);
  if (!score) return "Similarity: not measured yet";
  if (score.value === null) return "Similarity: face not clear enough";
  const verdict = score.value >= CONFIG.matchThreshold ? "looks like you" : "not you";
  return `Similarity: ${score.value.toFixed(2)} (threshold ${CONFIG.matchThreshold}), ${verdict}`;
}

function debugText(face) {
  const { head, eyes, gaze } = face;
  const eyeYaw = gaze.yaw - head.offYaw;
  const eyePitch = gaze.pitch - head.offPitch;
  return [
    `${face.name}: ${lookingText(face)}`,
    scoreText(face.box),
    `Head (off camera): ${side(head.offYaw, "left", "right")}, ${side(head.offPitch, "up", "down")}`,
    `Eyes add: ${side(eyeYaw, "left", "right")}, ${side(eyePitch, "up", "down")}`,
    `Gaze: ${side(gaze.yaw, "left", "right")}, ${side(gaze.pitch, "up", "down")}`,
    `Eye values (0–1): left ${eyes.left.toFixed(2)}, right ${eyes.right.toFixed(2)}, ` +
      `up ${eyes.up.toFixed(2)}, down ${eyes.down.toFixed(2)}, closed ${eyes.blink.toFixed(2)}`,
  ].join("\n");
}

// Какую причину показать, когда заметка скрыта (только для надписи)
function hiddenReason(state, faces, peeking) {
  if (enrolling) return "scanning";
  if (state === "present") return peeking ? "looking" : "checking";
  if (faces.length === 0) return "away";
  const isStranger = (face) => scoreFor(face.box)?.value < CONFIG.matchThreshold;
  return faces.some(isStranger) ? "notYou" : "checking";
}

function processFrame(faceFinder) {
  const now = performance.now();
  const result = faceFinder.detectForVideo(video, now);

  const faces = result.faceLandmarks.map((points, i) => {
    const head = headAngles(result.facialTransformationMatrixes[i].data);
    const eyes = eyeDirection(result.faceBlendshapes[i].categories);
    return {
      box: faceBox(points),
      head,
      eyes,
      gaze: gazeAngles(head, eyes, CONFIG),
      looking: isLookingAtScreen(head, eyes, CONFIG),
    };
  });
  visibleFaces = faces;
  // Экрану нужно знать, где лицо, чтобы включить «This is me» только для лица в овале
  ui.showFaces(faces.map((face) => face.box), canvas);

  // Хозяин — тот, чьё лицо совпало с отпечатком. Все остальные — посторонние
  const { state, index } = owner.update(faces.map((face) => face.box), now);
  let strangers = 0;
  faces.forEach((face, i) => {
    face.isOwner = i === index;
    face.name = face.isOwner ? "You" : `Stranger ${++strangers}`;
  });

  // Проверку запускаем до рисования: ей нужен чистый кадр с камеры
  if (enrolling) enrollStep(faces, now);
  else if (template) checkStep(faces, index, now);

  drawVideo();
  faces.forEach(drawFace);
  if (ui.isDebugOpen()) ui.showDebug(faces.map(debugText));
  ui.setButtons(describe && enrolling === null && (template === null || state === "present"));

  const strangerLooking = faces.some((face) => !face.isOwner && face.looking);
  const strangerBlur = updateBlur(strangerLooking, now);
  // Пока хозяин не узнан, заметка скрыта всегда
  const blurred = enrolling !== null || state !== "present" || strangerBlur;
  // Подглядыванием считаем только взгляд из-за плеча, когда хозяин на месте
  const report = updateReport(state === "present" && !enrolling && strangerLooking, now);
  ui.showReport(report);
  ui.setProtection(blurred ? hiddenReason(state, faces, report.peeking) : null, CONFIG.blurStrength);
  ui.clearOldMessage(now);
}

// Получить отпечаток лица. Пока считается один, новый не начинаем
async function takeDescriptor(face) {
  checking = true;
  lastCheckAt = performance.now();
  // Рамка нарисована зеркально, а вырезать лицо нужно из обычного видео
  const box = { ...face.box, x: canvas.width - face.box.x - face.box.width };
  try {
    return await describe(video, box);
  } catch (error) {
    console.error(error);
    lastError = error.message;
    return null; // не получилось — значит, уверенности нет
  } finally {
    checking = false;
  }
}

const isFacingCamera = (face) => Math.abs(face.head.offYaw) <= CONFIG.maxCheckYaw;

// Очередная проверка: это хозяин?
async function checkStep(faces, ownerIndex, now) {
  if (checking || now - lastCheckAt < CONFIG.checkEveryMs) return;
  const candidates = faces.filter(isFacingCamera);
  // Если хозяин уже найден, перепроверяем его. Иначе проверяем всех по очереди
  const face =
    ownerIndex !== -1
      ? candidates.find((f) => f === faces[ownerIndex])
      : candidates[nextFace++ % candidates.length];
  if (!face) return;

  const used = template;
  const descriptor = await takeDescriptor(face);
  if (used !== template) return; // пока считали, отпечаток поменяли
  const value = descriptor ? similarity(template, descriptor) : null;
  const time = performance.now();
  scores.push({ box: face.box, value, time });
  if (value !== null) owner.report(face.box, value >= CONFIG.matchThreshold, time);
}

// Подробности неудачной съёмки
function enrollDetails(s) {
  const average = s.answers ? Math.round(s.spentMs / s.answers) : 0;
  return [
    `scans ${s.samples.length}/${CONFIG.enrollSamples}`,
    `tries ${s.tries}`,
    `unclear ${s.unclear}`,
    `avg ${average} ms`,
    `frames without face ${s.noFace}`,
    `frames with head turned ${s.turned}` + (s.turned ? ` (${s.turnedBy}°)` : ""),
    lastError ? `error: ${lastError}` : "no errors",
  ].join(", ");
}

// Съёмка отпечатка после кнопки «Это я»
async function enrollStep(faces, now) {
  const session = enrolling;
  if (faces.length > 1) {
    enrolling = null;
    ui.showMessage("There are several people in view. Be alone and try again.");
    return;
  }
  if (now > session.deadline) {
    enrolling = null;
    ui.showMessage(
      "Couldn’t see your face clearly. Add some light, look at the camera and try again. " +
        `(${enrollDetails(session)})`,
      60000
    );
    return;
  }
  ui.showMessage(`Scanning your face: ${session.samples.length} of ${CONFIG.enrollSamples}. Look at the camera.`);
  const face = faces[0];
  // Считаем, что именно мешает, чтобы объяснить это, если не получится
  if (!face) session.noFace++;
  else if (!isFacingCamera(face)) {
    session.turned++;
    session.turnedBy = Math.round(Math.abs(face.head.offYaw));
  }
  if (checking || !face || !isFacingCamera(face) || now - lastCheckAt < 200) return;

  const startedAt = performance.now();
  session.tries++;
  const descriptor = await takeDescriptor(face);
  session.answers++;
  session.spentMs += performance.now() - startedAt;
  if (!descriptor) session.unclear++;
  if (!descriptor || enrolling !== session) return;
  session.samples.push(descriptor);
  if (session.samples.length < CONFIG.enrollSamples) return;

  enrolling = null;
  const average = averageDescriptor(session.samples);
  // Все снимки должны быть похожи друг на друга
  if (session.samples.some((sample) => similarity(average, sample) < CONFIG.matchThreshold)) {
    ui.showMessage("The scans didn’t match each other. Sit still and try again.");
    return;
  }
  template = average;
  scores = [];
  owner.enroll(face.box, performance.now());
  ui.showMessage("Got it. That’s you.", 1500);
  ui.showMainScreen();
}

// «This is me» и «Scan my face again»
function startEnrolling() {
  if (visibleFaces.length !== 1) {
    ui.showMessage(
      visibleFaces.length === 0
        ? "I can’t see a face. Sit in front of the camera and try again."
        : "There are several people in view. Be alone and try again."
    );
    return;
  }
  lastError = "";
  enrolling = {
    samples: [],
    deadline: performance.now() + 10000,
    tries: 0, answers: 0, unclear: 0, spentMs: 0, noFace: 0, turned: 0, turnedBy: 0,
  };
}
enrollButton.addEventListener("click", startEnrolling);
rescanButton.addEventListener("click", startEnrolling);

async function main() {
  startButton.disabled = true;
  try {
    await startCamera();
  } catch (error) {
    ui.showMessage(
      "Couldn’t start the camera. Allow camera access (icon next to the address), " +
        `close other apps that use it, then try again. (${error.name})`,
      Infinity
    );
    startButton.disabled = false;
    return;
  }
  startButton.hidden = true;
  document.getElementById("setup").hidden = false;

  let faceFinder;
  try {
    faceFinder = await loadFaceFinder();
  } catch (error) {
    ui.showMessage(
      `Couldn’t load face detection. Check your internet connection and reload the page. (${error.message})`,
      Infinity
    );
    return;
  }

  ui.showMessage("Loading face recognition…", Infinity);
  try {
    describe = await loadRecognizer();
  } catch (error) {
    // Без узнавания заметка так и останется скрытой
    ui.showMessage(
      `Couldn’t load face recognition. Check your internet connection and reload the page. (${error.message})`,
      Infinity
    );
    return;
  }

  ui.showMessage("", 0);
  let lastVideoTime = -1;
  function loop() {
    requestAnimationFrame(loop);
    // Обрабатываем только новые кадры. Сразу после подключения камеры
    // кадр может быть ещё пустым (ширина 0) — такой пропускаем
    if (video.videoWidth === 0 || video.readyState < 2 || video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;
    const now = performance.now();
    notePicture(now);
    // По зависшей картинке заметку не открываем
    if (!cameraWorks(now)) return;
    try {
      processFrame(faceFinder);
    } catch (error) {
      // Не смогли проверить кадр — значит, прячем
      console.error(error);
      ui.setProtection("noCamera", CONFIG.blurStrength);
    }
  }
  pictureChangedAt = performance.now();
  setInterval(watchCamera, 200);
  loop();
}

startButton.addEventListener("click", main);
