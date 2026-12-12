// Открывает камеру. На телефоне старается захватить как можно больше вокруг,
// чтобы человек за плечом чаще попадал в кадр.
// Каждое улучшение необязательное: не поддерживается — просто пропускаем.

// Телефон: управление пальцем и маленький экран
export const isPhone = () =>
  window.matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) <= 600;

const open = (video) => navigator.mediaDevices.getUserMedia({ video, audio: false });

export async function openCamera() {
  // На компьютере всё как было
  if (!isPhone()) return open({ width: { ideal: 1280 }, height: { ideal: 720 } });

  // Кадр 4:3 (у 16:9 обычно обрезаны края), без обрезки самим браузером.
  // «ideal» значит: если так нельзя, камера всё равно откроется
  const wanted = {
    width: { ideal: 1280 },
    height: { ideal: 960 },
    resizeMode: { ideal: "none" },
  };
  let stream = await open({ ...wanted, facingMode: "user" });
  stream = await switchToWideCamera(stream, wanted);
  await zoomOut(stream.getVideoTracks()[0]);
  return stream;
}

// Если среди передних камер есть явно широкоугольная, берём её.
// Угол обзора браузер не сообщает, поэтому судить можно только по названию
async function switchToWideCamera(stream, wanted) {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const wide = devices.find(
      (d) => d.kind === "videoinput" && /front|user/i.test(d.label) && /ultra|wide/i.test(d.label)
    );
    const current = stream.getVideoTracks()[0];
    if (!wide || wide.deviceId === current.getSettings().deviceId) return stream;

    // Некоторые телефоны не держат две камеры сразу, поэтому сначала закрываем текущую
    current.stop();
    try {
      return await open({ ...wanted, deviceId: { exact: wide.deviceId } });
    } catch (error) {
      console.warn("Wide camera failed, using the default one", error);
      return await open({ ...wanted, facingMode: "user" });
    }
  } catch (error) {
    console.warn("Could not look for a wide camera", error);
    // Если прежнюю камеру уже закрыли, открываем заново
    if (stream.getVideoTracks()[0].readyState === "live") return stream;
    return open({ ...wanted, facingMode: "user" });
  }
}

// Самое маленькое приближение, если браузер вообще умеет им управлять
async function zoomOut(track) {
  try {
    const min = track.getCapabilities?.().zoom?.min;
    if (min !== undefined) await track.applyConstraints({ advanced: [{ zoom: min }] });
  } catch (error) {
    console.warn("Zoom is not supported", error);
  }
}

// Что получилось на этом устройстве (для Debug)
export function cameraInfo(video) {
  const zoom = video.srcObject?.getVideoTracks()[0]?.getSettings().zoom;
  return `Camera: ${video.videoWidth}×${video.videoHeight}, zoom ${zoom ?? "not supported"}`;
}
