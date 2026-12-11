// Расчёты: куда повёрнута голова и когда размывать текст.

const toDegrees = (radians) => (radians * 180) / Math.PI;

// MediaPipe даёт для каждого лица таблицу из 16 чисел (матрица 4×4, по столбцам):
// в ней записано, как повёрнута голова и где она находится относительно камеры.
export function headAngles(m) {
  // Направление, куда «смотрит нос»
  const length = Math.hypot(m[8], m[9], m[10]);
  const fx = m[8] / length;
  const fy = m[9] / length;
  const fz = m[10] / length;

  // Поворот головы: yaw — влево/вправо, pitch — вверх/вниз
  const yaw = toDegrees(Math.atan2(fx, fz));
  const pitch = toDegrees(Math.asin(fy));

  // Направление от головы к камере. Человек, стоящий сбоку, должен повернуть
  // голову, чтобы смотреть в экран, поэтому сравниваем поворот именно с ним.
  const [x, y, z] = [-m[12], -m[13], -m[14]];
  const distance = Math.hypot(x, y, z);
  const cameraYaw = distance ? toDegrees(Math.atan2(x, z)) : 0;
  const cameraPitch = distance ? toDegrees(Math.asin(y / distance)) : 0;

  return {
    yaw,
    pitch,
    offYaw: yaw - cameraYaw, // насколько голова смотрит мимо камеры
    offPitch: pitch - cameraPitch,
  };
}

// Куда скошены глаза. MediaPipe даёт набор чисел от 0 до 1 («blendshapes»).
// «Left» и «Right» в их названиях — левый и правый глаз самого человека.
export function eyeDirection(categories) {
  const score = Object.fromEntries(categories.map((c) => [c.categoryName, c.score]));
  const both = (a, b) => (score[a] + score[b]) / 2;

  // Когда человек смотрит влево, левый глаз идёт наружу, а правый — к носу
  const left = both("eyeLookOutLeft", "eyeLookInRight");
  const right = both("eyeLookInLeft", "eyeLookOutRight");
  const up = both("eyeLookUpLeft", "eyeLookUpRight");
  const down = both("eyeLookDownLeft", "eyeLookDownRight");
  const blink = both("eyeBlinkLeft", "eyeBlinkRight");

  return { left, right, up, down, blink };
}

// Взгляд = поворот головы + поворот глаз.
// Знаки те же, что у головы: плюс — влево (для самого человека) и вверх.
export function gazeAngles(head, eyes, config) {
  return {
    yaw: head.offYaw + (eyes.left - eyes.right) * config.eyeYawDegrees,
    pitch: head.offPitch + (eyes.up - eyes.down) * config.eyePitchDegrees,
  };
}

export function isLookingAtScreen(head, eyes, config) {
  if (eyes.blink > config.blinkLimit) return false;
  if (Math.abs(head.offYaw) > config.maxHeadYaw) return false;
  const gaze = gazeAngles(head, eyes, config);
  return (
    Math.abs(gaze.yaw) <= config.maxGazeYaw &&
    Math.abs(gaze.pitch) <= config.maxGazePitch
  );
}

// Сходство двух отпечатков лица: 1 — одинаковые, 0 — совсем разные
export function similarity(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  return Math.max(0, 1 - Math.sqrt(sum));
}

// Средний отпечаток из нескольких снимков
export function averageDescriptor(samples) {
  return Array.from(samples[0], (_, i) =>
    samples.reduce((sum, sample) => sum + sample[i], 0) / samples.length
  );
}

// Насколько два положения лица отличаются по месту и размеру
// (Infinity — слишком сильно, это не может быть то же лицо)
export function boxDifference(before, after, config) {
  const move =
    Math.hypot(
      after.x + after.width / 2 - (before.x + before.width / 2),
      after.y + after.height / 2 - (before.y + before.height / 2)
    ) / before.width;
  const size = Math.max(after.width / before.width, before.width / after.width);
  if (move > config.ownerMaxMove || size > config.ownerMaxSizeChange) return Infinity;
  return move + (size - 1);
}

// Решает, какое из лиц в кадре — хозяин.
// Хозяином лицо становится ТОЛЬКО после проверки по отпечатку. Между
// проверками мы следим за ним по положению в кадре.
export function createOwnerIdentity(config) {
  let enrolled = false;
  let box = null; // где сейчас подтверждённый хозяин (null — не подтверждён)
  let seenAt = 0; // когда его в последний раз видели в кадре
  let verifiedAt = 0; // когда отпечаток в последний раз совпал
  let candidate = null; // лицо, которое пока совпало не все нужные разы

  const near = (a, b) => boxDifference(a, b, config) !== Infinity;

  return {
    // Отпечаток снят: человек перед камерой и есть хозяин
    enroll(newBox, now) {
      enrolled = true;
      box = newBox;
      seenAt = verifiedAt = now;
      candidate = null;
    },

    // Результат проверки лица. match: true — это хозяин, false — не он
    report(checkedBox, match, now) {
      const isOwnerBox = box !== null && near(box, checkedBox);
      if (!match) {
        if (isOwnerBox) box = null; // на месте хозяина кто-то другой
        if (candidate && near(candidate.box, checkedBox)) candidate = null;
        return;
      }
      if (isOwnerBox) {
        verifiedAt = now;
        return;
      }
      const count = candidate && near(candidate.box, checkedBox) ? candidate.count + 1 : 1;
      candidate = { box: checkedBox, count };
      if (count >= config.matchesNeeded) {
        box = checkedBox;
        seenAt = verifiedAt = now;
        candidate = null;
      }
    },

    // Вызывается на каждом кадре. Возвращает номер лица хозяина (или -1)
    update(boxes, now) {
      if (!enrolled) return { state: "none", index: -1 };
      if (box && (now - seenAt > config.ownerLostAfterMs || now - verifiedAt > config.maxUnverifiedMs)) {
        box = null;
      }
      if (!box) return { state: "searching", index: -1 };

      let index = -1;
      let best = Infinity;
      boxes.forEach((other, i) => {
        const d = boxDifference(box, other, config);
        if (d < best) {
          best = d;
          index = i;
        }
      });
      if (index !== -1) {
        box = boxes[index];
        seenAt = now;
      }
      return { state: "present", index };
    },
  };
}

// Решает, должен ли текст быть размыт.
// Вызывается на каждом кадре: update(смотрит ли сейчас посторонний, время в мс).
export function createBlurTimer(config) {
  let blurred = false;
  let lookingSince = null; // когда посторонний начал смотреть
  let lastSeen = null; // когда его взгляд видели в последний раз

  return function update(strangerLooking, now) {
    if (strangerLooking) {
      if (lookingSince === null) lookingSince = now;
      lastSeen = now;
      if (now - lookingSince >= config.blurAfterMs) blurred = true;
    } else if (lastSeen !== null) {
      const quietFor = now - lastSeen;
      if (quietFor > config.ignoreGapMs) lookingSince = null;
      if (blurred && quietFor >= config.unblurAfterMs) blurred = false;
    }
    return blurred;
  };
}
