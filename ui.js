// Всё, что видно на экране: надписи, экраны, отчёт. Решений о защите здесь нет.
import { CONFIG } from "./config.js";

const $ = (id) => document.getElementById(id);

// Причины, по которым заметка скрыта: заголовок и пояснение
const REASONS = {
  looking: ["Someone is looking", "Your note will come back when they look away"],
  away: ["You’re not in the frame", "Come back and your note will reappear"],
  notYou: ["This isn’t you", "Only the person who pressed “This is me” can see the note"],
  checking: ["Checking it’s you…", "Look at the camera for a moment"],
  scanning: ["Scanning your face…", "Keep looking at camera"],
  noCamera: ["Camera stopped", "Check your camera. Your note will stay hidden until the picture is back"],
};

let messageUntil = 0; // до какого момента не стирать сообщение
let shownReason; // что сейчас показано (пока ничего)
let noteHadFocus = false;
// Пока заметка скрыта, её текст лежит здесь, а не в поле на странице
let hiddenNote = null;

// Экран «This is me» превращается в экран сканирования и обратно.
// Ход сканирования узнаём из сообщения, которое присылает app.js
function showScanning(text) {
  const match = text.match(/^Scanning your face: (\d+) of (\d+)/);
  const total = match ? Number(match[2]) : 5;
  const current = match ? Math.min(Number(match[1]) + 1, total) : 0;

  $("setup").classList.toggle("scanning", Boolean(match));
  $("progress").hidden = !match;
  $("setupTitle").textContent = match ? "Scanning your face" : "Set up your face check";
  $("setupText").textContent = match
    ? "Keep looking at camera"
    : "Sit alone in front of the camera and look straight at it";
  $("progressText").textContent = match ? `Scan ${current} of ${total}` : "";
  $("progressFill").style.width = `${(current / total) * 100}%`;
  const bar = $("progress").querySelector(".bar");
  bar.setAttribute("aria-valuenow", current);
  bar.setAttribute("aria-valuemax", total);
}

export function showMessage(text, ms = 3000) {
  showScanning(text);
  $("startMessage").textContent = text;
  $("mainMessage").textContent = text;
  messageUntil = performance.now() + ms;
}

export function clearOldMessage(now) {
  if (messageUntil && now >= messageUntil) {
    showMessage("", 0);
    messageUntil = 0;
  }
}

// Переход на основной экран: окно камеры переезжает туда же
export function showMainScreen() {
  if (!$("mainScreen").hidden) return;
  $("mainCamera").append($("canvas"));
  $("startScreen").hidden = true;
  $("mainScreen").hidden = false;
}

let buttonsAllowed = false; // app.js разрешает нажимать кнопки
let faceInOval = false; // лицо стоит в овале

const updateEnrollButton = () => ($("enrollButton").disabled = !(buttonsAllowed && faceInOval));

export function setButtons(enabled) {
  buttonsAllowed = Boolean(enabled);
  $("rescanButton").disabled = !buttonsAllowed;
  updateEnrollButton();
}

// Размеры окна камеры и овала (в единицах рисунка SVG).
// На компьютере окно широкое, на телефоне — вертикальное с большим овалом.
// Условие для телефона такое же, как в style.css
const phone = window.matchMedia("(max-width: 600px) and (orientation: portrait)");
const WIDE = { width: 820, height: 460, rx: 110, ry: 151 };
const TALL = { width: 600, height: 800, rx: 200, ry: 280 };
const ovalShape = () => (phone.matches ? TALL : WIDE);

// Рисуем затемнение, уголки и овал под нужные размеры
function drawGuides() {
  const { width: w, height: h, rx, ry } = ovalShape();
  const [cx, cy] = [w / 2, h / 2];
  const oval = `M${cx} ${cy - ry} A${rx} ${ry} 0 1 1 ${cx} ${cy + ry} A${rx} ${ry} 0 1 1 ${cx} ${cy - ry} Z`;
  const guides = document.querySelector(".guides");
  const set = (selector, name, value) => guides.querySelector(selector).setAttribute(name, value);
  guides.setAttribute("viewBox", `0 0 ${w} ${h}`);
  set(".shade", "d", `M-2 -2 H${w + 2} V${h + 2} H-2 Z ${oval}`);
  set(
    ".corners",
    "d",
    `M27.5 70 V27.5 H70 M${w - 70} 27.5 H${w - 27.5} V70 ` +
      `M${w - 27.5} ${h - 70} V${h - 27.5} H${w - 70} M70 ${h - 27.5} H27.5 V${h - 70}`
  );
  set(".oval", "cx", cx);
  set(".oval", "cy", cy);
  set(".oval", "rx", rx);
  set(".oval", "ry", ry);
  set(".ring", "d", oval);
}
drawGuides();
phone.addEventListener("change", drawGuides);

// Где сейчас лица. boxes — рамки в пикселях кадра, frame — размер кадра.
// Нужно только для кнопки «This is me»
export function showFaces(boxes, frame) {
  if ($("setup").hidden || $("startScreen").hidden) return;

  // Переводим рамку в координаты окна камеры, кадр в нём обрезан по краям
  const { width, height, rx, ry } = ovalShape();
  const scale = Math.max(width / frame.width, height / frame.height);
  const limits = phone.matches
    ? [CONFIG.phoneOvalMinFace, CONFIG.phoneOvalMaxFace, CONFIG.phoneOvalMaxOffset]
    : [CONFIG.ovalMinFace, CONFIG.ovalMaxFace, CONFIG.ovalMaxOffset];
  const [minFace, maxFace, maxOffset] = limits;
  const hint = () => {
    if (boxes.length === 0) return "Put your face inside the oval";
    if (boxes.length > 1) return "Only one person should be in view";
    const [box] = boxes;
    const x = (box.x + box.width / 2) * scale + (width - frame.width * scale) / 2;
    const y = (box.y + box.height / 2) * scale + (height - frame.height * scale) / 2;
    const size = (box.height * scale) / (2 * ry); // доля высоты овала
    if (size < minFace) return "Move closer to the camera";
    if (size > maxFace) return "Move a little further away";
    if (Math.hypot((x - width / 2) / rx, (y - height / 2) / ry) > maxOffset) {
      return "Put your face inside the oval";
    }
    return "";
  };
  const text = hint();
  faceInOval = text === "";
  if ($("ovalHint").textContent !== text) $("ovalHint").textContent = text;
  updateEnrollButton();
}

// reason = null — заметка видна, иначе одна из причин выше
export function setProtection(reason) {
  if (reason === shownReason) return;
  const note = $("note");
  const box = $("noteBox");
  const hide = reason !== null;
  box.classList.toggle("concealed", hide);
  $("mainScreen").dataset.state = hide ? "hidden" : "protected";

  // Скрытую заметку нельзя ни редактировать, ни скопировать.
  // Её текст убираем из поля совсем, а при показе возвращаем на место
  if (hide && !hiddenNote) {
    // Курсор и прокрутку запоминаем до того, как снимем выделение
    const { value, selectionStart, selectionEnd, scrollTop } = note;
    hiddenNote = { value, selectionStart, selectionEnd, scrollTop };
    noteHadFocus = document.activeElement === note;
    note.value = "";
    window.getSelection().removeAllRanges();
  }
  note.inert = hide;
  if (!hide && hiddenNote) {
    note.value = hiddenNote.value;
    if (noteHadFocus) note.focus();
    note.setSelectionRange(hiddenNote.selectionStart, hiddenNote.selectionEnd);
    note.scrollTop = hiddenNote.scrollTop;
    hiddenNote = null;
  }

  $("status").textContent = hide ? "Hidden" : "Protected";
  $("status").className = `status ${hide ? "hidden-state" : "safe-state"}`;
  if (hide) {
    [$("reasonTitle").textContent, $("reasonText").textContent] = REASONS[reason];
  }
  shownReason = reason;
}

export function showReport({ count, seconds }) {
  $("peekCount").textContent = count;
  $("peekSeconds").textContent = Math.round(seconds);
}

export const isDebugOpen = () => !$("debug").hidden;

$("debugButton").addEventListener("click", () => {
  $("debug").hidden = !$("debug").hidden;
  $("debugButton").setAttribute("aria-expanded", String(isDebugOpen()));
});

export function showDebug(descriptions, camera) {
  $("faceCount").textContent = descriptions.length;
  $("faceList").replaceChildren(
    // Последней строкой — что за картинку даёт камера (в число лиц не входит)
    ...[...descriptions, ...(camera ? [camera] : [])].map((text) => {
      const item = document.createElement("li");
      item.textContent = text;
      return item;
    })
  );
}
