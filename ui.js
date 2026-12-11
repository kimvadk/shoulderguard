// Всё, что видно на экране: надписи, экраны, отчёт. Решений о защите здесь нет.

const $ = (id) => document.getElementById(id);

// Причины, по которым заметка скрыта: заголовок и пояснение
const REASONS = {
  looking: ["Someone is looking", "Your note will come back when they look away."],
  away: ["You’re not in the frame", "Come back and your note will reappear."],
  notYou: ["This isn’t you", "Only the person who pressed “This is me” can see the note."],
  checking: ["Checking it’s you…", "Look at the camera for a moment."],
  scanning: ["Scanning your face…", "Look straight at the camera."],
  noCamera: ["Camera stopped", "Check your camera. Your note will stay hidden until the picture is back."],
};

let messageUntil = 0; // до какого момента не стирать сообщение
let shownReason; // что сейчас показано (пока ничего)
let noteHadFocus = false;

export function showMessage(text, ms = 3000) {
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

export function setButtons(enabled) {
  $("enrollButton").disabled = !enabled;
  $("rescanButton").disabled = !enabled;
}

// reason = null — заметка видна, иначе одна из причин выше
export function setProtection(reason, blurStrength) {
  if (reason === shownReason) return;
  const note = $("note");
  const box = $("noteBox");
  const hide = reason !== null;
  const wasHidden = box.classList.contains("concealed");

  box.style.setProperty("--blur", `${blurStrength}px`);
  box.classList.toggle("concealed", hide);

  // Скрытую заметку нельзя ни редактировать, ни скопировать
  if (hide && !wasHidden) {
    noteHadFocus = document.activeElement === note;
    window.getSelection().removeAllRanges();
  }
  note.inert = hide;
  if (!hide && wasHidden && noteHadFocus) note.focus();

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

export function showDebug(descriptions) {
  $("faceCount").textContent = descriptions.length;
  $("faceList").replaceChildren(
    ...descriptions.map((text) => {
      const item = document.createElement("li");
      item.textContent = text;
      return item;
    })
  );
}
