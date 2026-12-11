// Узнавание лица: бесплатная открытая библиотека face-api.
// Из интернета скачиваются только сама библиотека и модели. Картинка с камеры
// и «отпечаток» лица никуда не отправляются и нигде не сохраняются.

const PACKAGE = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15";

export async function loadRecognizer() {
  const faceapi = await import(`${PACKAGE}/dist/face-api.esm.js`);
  await faceapi.tf.ready();
  await Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(`${PACKAGE}/model`),
    faceapi.nets.faceLandmark68Net.loadFromUri(`${PACKAGE}/model`),
    faceapi.nets.faceRecognitionNet.loadFromUri(`${PACKAGE}/model`),
  ]);
  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 });

  // Вырезает лицо из кадра и возвращает его отпечаток (128 чисел).
  // Если лицо разглядеть не получилось — возвращает null.
  // box — рамка в координатах НЕ зеркального видео.
  return async function describe(video, box) {
    // Берём лицо с запасом по краям
    const margin = box.width * 0.4;
    const crop = document.createElement("canvas");
    crop.width = Math.round(box.width + margin * 2);
    crop.height = Math.round(box.height + margin * 2);
    crop
      .getContext("2d")
      .drawImage(
        video,
        box.x - margin, box.y - margin, crop.width, crop.height,
        0, 0, crop.width, crop.height
      );

    const found = await faceapi
      .detectAllFaces(crop, options)
      .withFaceLandmarks()
      .withFaceDescriptors();

    // Если в вырезанный кусок попало два лица, берём то, что в середине
    const offCenter = ({ detection: { box: b } }) =>
      Math.hypot(b.x + b.width / 2 - crop.width / 2, b.y + b.height / 2 - crop.height / 2);
    const middle = found.sort((a, b) => offCenter(a) - offCenter(b))[0];
    if (!middle || offCenter(middle) > box.width / 2) return null;
    return middle.descriptor;
  };
}
