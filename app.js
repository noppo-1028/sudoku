import {
  DIFFICULTIES, STAT_MODES, createStatistics, validStatistics, recordClear,
  errorCells, isComplete, peers, createGame, enterDigit, clearCell, undoMove,
  undoAll, capturePosition, applyPosition, formatElapsed,
} from "./sudoku.js";
import { setupPhoto } from "./photo.js";

const STORAGE_KEY = "sudoku-game-v1";
const GAME_LABELS = { ...DIFFICULTIES, photo: { label: "写真" }, manual: { label: "手入力" } };
const $ = selector => document.querySelector(selector);
const menu = $("#menu");
const gameScreen = $("#game");
const board = $("#board");
const keypad = $("#keypad");
const notice = $("#notice");
const status = $("#game-status");
const undoButton = $("#undo");
const difficultyButtons = [...document.querySelectorAll(".difficulty")];
const importButtons = [$("#photo-open"), $("#manual-open")];
let statistics = createStatistics();
let game = loadGame();
let worker = null;
let lastComplete = false;
let timerStartedAt = null;
let timerInterval = null;
let undoHoldTimer = null;
let undoPointerId = null;
let suppressUndoClick = false;
let keypadHoldTimer = null;
let keypadPointerId = null;
let keypadHoldCell = null;
let suppressKeypadClick = false;
let completionDate = null;

function showNotice(message) {
  notice.textContent = message;
  notice.hidden = false;
}

function digits(array) {
  return Array.isArray(array) && array.length === 81 &&
    array.every(number => Number.isInteger(number) && number >= 0 && number <= 9);
}

function validPosition(value, puzzle) {
  return value && digits(value.values) &&
    puzzle.every((number, i) => !number || value.values[i] === number) &&
    Array.isArray(value.notes) && value.notes.length === 81 &&
    value.notes.every(mask => Number.isInteger(mask) && mask >= 0 && mask <= 0b111111111) &&
    Array.isArray(value.order) && value.order.length === 81 &&
    value.order.every(number => Number.isSafeInteger(number) && number >= 0) &&
    Number.isSafeInteger(value.sequence) && value.sequence >= 0 &&
    value.order.every(number => number <= value.sequence) &&
    Number.isInteger(value.active) && value.active >= 0 && value.active < 81 &&
    (value.mode === "normal" || value.mode === "memo") &&
    Array.isArray(value.history) && value.history.every(entry =>
      Array.isArray(entry) && entry.length === 4 &&
      Number.isInteger(entry[0]) && entry[0] >= 0 && entry[0] < 81 && !puzzle[entry[0]] &&
      Number.isInteger(entry[1]) && entry[1] >= 0 && entry[1] <= 9 &&
      Number.isInteger(entry[2]) && entry[2] >= 0 && entry[2] <= 0b111111111 &&
      Number.isSafeInteger(entry[3]) && entry[3] >= 0 && entry[3] <= value.sequence);
}

function validGame(value) {
  return value && Object.hasOwn(GAME_LABELS, value.difficulty) &&
    digits(value.puzzle) && validPosition(value, value.puzzle) &&
    Number.isFinite(value.elapsedMs) && value.elapsedMs >= 0 && value.elapsedMs <= Number.MAX_SAFE_INTEGER &&
    typeof value.clearRecorded === "boolean" &&
    (value.checkpoint === null || validPosition(value.checkpoint, value.puzzle));
}

function loadGame() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    if (parsed && typeof parsed === "object") {
      // 追加前の保存データにも既定値を補い、途中のゲームを引き継ぐ。
      if (!Object.hasOwn(parsed, "history")) parsed.history = [];
      if (!Object.hasOwn(parsed, "elapsedMs")) parsed.elapsedMs = 0;
      if (!Object.hasOwn(parsed, "checkpoint")) parsed.checkpoint = null;
      if (!Object.hasOwn(parsed, "clearRecorded")) parsed.clearRecorded = isComplete(parsed);
    }
    if (!validGame(parsed)) throw new Error("保存データの形式が正しくありません。");
    if (Object.hasOwn(parsed, "statistics")) {
      if (!validStatistics(parsed.statistics)) throw new Error("統計データの形式が正しくありません。");
      statistics = parsed.statistics;
      delete parsed.statistics;
    }
    return parsed;
  } catch (error) {
    showNotice(`途中経過を読み込めませんでした。${error.message}`);
    return null;
  }
}

function saveGame() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...game, statistics }));
    return true;
  } catch (error) {
    showNotice(`途中経過を保存できませんでした。${error.message}`);
    return false;
  }
}

function cancelUndoHold() {
  if (undoHoldTimer !== null) clearTimeout(undoHoldTimer);
  undoHoldTimer = null;
}

function cancelKeypadHold() {
  if (keypadHoldTimer !== null) clearTimeout(keypadHoldTimer);
  keypadHoldTimer = null;
  keypadPointerId = null;
  keypadHoldCell = null;
}

function updateElapsed() {
  const now = performance.now();
  const elapsed = Math.max(0, now - timerStartedAt);
  game.elapsedMs += elapsed;
  statistics[game.difficulty].playTimeMs += elapsed;
  timerStartedAt = now;
  $("#game-time").textContent = formatElapsed(game.elapsedMs);
}

function stopTimer() {
  if (timerStartedAt === null) return;
  updateElapsed();
  timerStartedAt = null;
  clearInterval(timerInterval);
  timerInterval = null;
  saveGame();
}

function syncTimer() {
  // メニュー表示中・バックグラウンド・クリア後はプレイ時間に含めない。
  const running = game && !gameScreen.hidden && document.visibilityState === "visible" && !isComplete(game);
  if (!running) {
    stopTimer();
  } else if (timerStartedAt === null) {
    timerStartedAt = performance.now();
    timerInterval = setInterval(() => {
      if (gameScreen.hidden || document.visibilityState !== "visible") {
        stopTimer();
        return;
      }
      updateElapsed();
      saveGame();
    }, 1000);
  }
  if (game) $("#game-time").textContent = formatElapsed(game.elapsedMs);
}

function updateMenu() {
  $("#resume").hidden = !game;
  $("#resume").firstChild.textContent = game ? `続きから（${GAME_LABELS[game.difficulty].label}） ` : "続きから ";
  const entries = STAT_MODES.map(mode => statistics[mode]);
  $("#total-clears").textContent = `${entries.reduce((sum, entry) => sum + entry.count, 0)}回`;
  $("#total-time").textContent = formatElapsed(entries.reduce((sum, entry) => sum + entry.playTimeMs, 0));
  for (const mode of STAT_MODES) {
    const entry = statistics[mode];
    const row = document.querySelector(`[data-stat-mode="${mode}"]`);
    const count = `${entry.count}回`;
    const playTime = formatElapsed(entry.playTimeMs);
    const minimum = entry.count ? formatElapsed(entry.minMs) : "—";
    const average = entry.count ? formatElapsed(entry.clearTimeMs / entry.count) : "—";
    const maximum = entry.count ? formatElapsed(entry.maxMs) : "—";
    row.querySelector(".stat-count").textContent = count;
    row.querySelector(".stat-play-time").textContent = playTime;
    row.querySelector(".stat-min").textContent = minimum;
    row.querySelector(".stat-average").textContent = average;
    row.querySelector(".stat-max").textContent = maximum;
    const buttonStatistics = document.querySelector(`[data-button-stat-mode="${mode}"]`);
    const items = [
      `クリア ${count}`,
      `累積 ${playTime}`,
      `最小 ${minimum}`,
      `平均 ${average}`,
      `最大 ${maximum}`,
    ];
    buttonStatistics.replaceChildren(...items.map(text => {
      const item = document.createElement("span");
      item.textContent = text;
      return item;
    }));
  }
}

function showMenu() {
  cancelUndoHold();
  cancelKeypadHold();
  photo.close();
  if ($("#celebration").open) $("#celebration").close();
  gameScreen.hidden = true;
  syncTimer();
  menu.hidden = false;
  $("#menu-button").hidden = true;
  updateMenu();
}

function showGame() {
  photo.close();
  menu.hidden = true;
  gameScreen.hidden = false;
  $("#menu-button").hidden = false;
  lastComplete = isComplete(game) && game.clearRecorded;
  render();
}

function makeBoard() {
  for (let i = 0; i < 81; i++) {
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "cell";
    cell.addEventListener("click", () => {
      game.active = i;
      saveGame();
      render();
    });
    board.append(cell);
  }
  for (let digit = 1; digit <= 9; digit++) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = digit;
    button.setAttribute("aria-label", `${digit}を入力`);
    button.addEventListener("pointerdown", event => {
      if (event.button !== 0 || !event.isPrimary) return;
      suppressKeypadClick = false;
      if (!game || game.mode !== "memo") return;
      cancelKeypadHold();
      keypadPointerId = event.pointerId;
      keypadHoldCell = game.active;
      button.setPointerCapture(event.pointerId);
      keypadHoldTimer = setTimeout(() => {
        keypadHoldTimer = null;
        // 長押し後に発生するクリックは抑止し、数字とメモを二重入力しない。
        suppressKeypadClick = true;
        if (gameScreen.hidden || document.visibilityState !== "visible" ||
            !game || game.mode !== "memo" || game.active !== keypadHoldCell) return;
        inputDigit(digit, true);
      }, 600);
    });
    button.addEventListener("pointermove", event => {
      if (event.pointerId !== keypadPointerId || keypadHoldTimer === null) return;
      const rect = button.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) {
        cancelKeypadHold();
        suppressKeypadClick = true;
      }
    });
    button.addEventListener("pointerup", event => {
      if (event.pointerId === keypadPointerId) cancelKeypadHold();
    });
    button.addEventListener("pointercancel", event => {
      if (event.pointerId !== keypadPointerId) return;
      cancelKeypadHold();
      suppressKeypadClick = true;
    });
    button.addEventListener("lostpointercapture", event => {
      if (event.pointerId !== keypadPointerId) return;
      cancelKeypadHold();
      suppressKeypadClick = true;
    });
    button.addEventListener("contextmenu", event => event.preventDefault());
    button.addEventListener("click", event => {
      if (event.detail !== 0 && suppressKeypadClick) {
        suppressKeypadClick = false;
        return;
      }
      inputDigit(digit);
    });
    keypad.append(button);
  }
}

function render() {
  const errors = errorCells(game);
  const complete = isComplete(game);
  const selectedValue = game.values[game.active];
  const counts = Array(10).fill(0);
  for (const value of game.values) {
    if (value) counts[value]++;
  }
  $("#difficulty-label").textContent = GAME_LABELS[game.difficulty].label;
  $("#normal").setAttribute("aria-pressed", String(game.mode === "normal"));
  $("#memo").setAttribute("aria-pressed", String(game.mode === "memo"));
  undoButton.disabled = game.history.length === 0;
  $("#checkpoint-label").textContent = game.checkpoint ? "復元" : "一時保存";

  [...keypad.children].forEach((button, index) => {
    const digit = index + 1;
    const complete = counts[digit] >= 9;
    button.classList.toggle("digit-complete", complete);
    const memoHint = game.mode === "memo" ? "。短押しでメモ、長押しで数字入力" : "";
    button.setAttribute("aria-label", `${digit}を入力${complete ? "、盤面に9個以上" : ""}${memoHint}`);
  });

  [...board.children].forEach((cell, index) => {
    const value = game.values[index];
    const notes = game.notes[index];
    const row = Math.floor(index / 9);
    const column = index % 9;
    cell.className = "cell";
    cell.classList.toggle("given", Boolean(game.puzzle[index]));
    cell.classList.toggle("active", index === game.active);
    cell.classList.toggle("related", peers(index, game.active));
    cell.classList.toggle("same-number", Boolean(selectedValue) && value === selectedValue);
    cell.classList.toggle("error", errors.has(index));
    cell.classList.toggle("box-bottom", row === 2 || row === 5);
    cell.classList.toggle("last-row", row === 8);
    cell.setAttribute("aria-pressed", String(index === game.active));
    cell.setAttribute("tabindex", index === game.active ? "0" : "-1");
    const noteDigits = Array.from({ length: 9 }, (_, i) => i + 1).filter(digit => notes & (1 << (digit - 1)));
    let description = value ? `${value}${game.puzzle[index] ? "、固定" : ""}` : "空白";
    if (!value && noteDigits.length) description += `、メモ ${noteDigits.join("、")}`;
    if (errors.has(index)) description += "、重複エラー";
    cell.setAttribute("aria-label", `${row + 1}行${column + 1}列、${description}`);
    cell.replaceChildren();
    if (value) {
      cell.textContent = value;
    } else if (notes) {
      const container = document.createElement("span");
      container.className = "notes";
      container.setAttribute("aria-hidden", "true");
      for (let digit = 1; digit <= 9; digit++) {
        const note = document.createElement("span");
        note.textContent = notes & (1 << (digit - 1)) ? digit : "";
        container.append(note);
      }
      cell.append(container);
    }
  });

  syncTimer();
  if (complete) {
    status.textContent = "クリア！おめでとうございます。";
    if (!lastComplete) {
      // 完成状態への遷移だけで記録・お祝いを行い、再描画では繰り返さない。
      if (recordClear(statistics, game)) saveGame();
      completionDate = new Date();
      $("#celebration-save-status").textContent = "";
      $("#celebration-message").value = "";
      status.setAttribute("role", "alert");
      $("#celebration").showModal();
    }
  } else {
    completionDate = null;
    status.setAttribute("role", "status");
    status.textContent = errors.size ? "赤い数字が重複しています" : game.mode === "memo" ? "メモモード（長押しで数字入力）" : "";
  }
  lastComplete = complete;
}

function inputDigit(digit, forceValue = false) {
  if (!game || !enterDigit(game, digit, forceValue)) return;
  saveGame();
  render();
}

function drawResultGrid(context, values, givens, x, y, size) {
  const cellSize = size / 9;
  context.fillStyle = "#fff";
  context.fillRect(x, y, size, size);
  for (let line = 0; line <= 9; line++) {
    context.lineWidth = line % 3 === 0 ? 4 : 1;
    context.strokeStyle = line % 3 === 0 ? "#526779" : "#cfd9de";
    context.beginPath();
    context.moveTo(x + line * cellSize, y);
    context.lineTo(x + line * cellSize, y + size);
    context.moveTo(x, y + line * cellSize);
    context.lineTo(x + size, y + line * cellSize);
    context.stroke();
  }
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = `500 ${Math.round(cellSize * 0.54)}px -apple-system, BlinkMacSystemFont, sans-serif`;
  for (let index = 0; index < 81; index++) {
    if (!values[index]) continue;
    const row = Math.floor(index / 9);
    const column = index % 9;
    context.fillStyle = givens[index] ? "#243b4f" : "#397196";
    context.fillText(String(values[index]), x + (column + 0.5) * cellSize, y + (row + 0.5) * cellSize);
  }
}

function downloadResultImage(message) {
  if (!game || !completionDate || !isComplete(game)) {
    throw new Error("クリア結果を確認できません。");
  }
  const canvas = document.createElement("canvas");
  canvas.width = 1400;
  canvas.height = message ? 1040 : 980;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("画像を作成できませんでした。");

  context.fillStyle = "#f5f4ef";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#172d46";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = "700 46px -apple-system, BlinkMacSystemFont, sans-serif";
  context.fillText("数独日和 クリア記録", 700, 76);
  context.fillStyle = "#526779";
  context.font = "24px -apple-system, BlinkMacSystemFont, sans-serif";
  context.fillText(`クリア日時：${completionDate.toLocaleString("ja-JP")}`, 700, 146);
  context.fillText(`クリア時間：${formatElapsed(game.elapsedMs)}`, 700, 194);
  if (message) {
    context.fillStyle = "#294d64";
    context.font = "700 30px -apple-system, BlinkMacSystemFont, sans-serif";
    context.fillText(message, 700, 246, 1240);
  }

  const gridSize = 540;
  const offset = message ? 60 : 0;
  const gridY = 320 + offset;
  context.fillStyle = "#294d64";
  context.font = "700 28px -apple-system, BlinkMacSystemFont, sans-serif";
  context.fillText("初期問題", 350, 270 + offset);
  context.fillText("完成した盤面", 1050, 270 + offset);
  drawResultGrid(context, game.puzzle, game.puzzle, 80, gridY, gridSize);
  drawResultGrid(context, game.values, game.puzzle, 780, gridY, gridSize);

  context.font = "20px -apple-system, BlinkMacSystemFont, sans-serif";
  context.fillStyle = "#243b4f";
  context.textAlign = "left";
  context.fillText("■ 初期からある数字", 390, 920 + offset);
  context.fillStyle = "#397196";
  context.fillText("■ 解答した数字", 700, 920 + offset);

  const imageUrl = canvas.toDataURL("image/png");
  if (!imageUrl.startsWith("data:image/png")) throw new Error("PNG画像への変換に失敗しました。");
  const link = document.createElement("a");
  const date = completionDate;
  const twoDigits = value => String(value).padStart(2, "0");
  link.href = imageUrl;
  link.download = `数独クリア記録-${date.getFullYear()}${twoDigits(date.getMonth() + 1)}${twoDigits(date.getDate())}-${twoDigits(date.getHours())}${twoDigits(date.getMinutes())}.png`;
  link.hidden = true;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
  }
}

function setGenerationPending(pending) {
  difficultyButtons.forEach(button => { button.disabled = pending; });
  importButtons.forEach(button => { button.disabled = pending; });
  $("#resume").disabled = pending;
}

function startGame(difficulty) {
  if (worker) return;
  if (game && !confirm("保存されているゲームを終了し、新しいゲームを始めますか？")) return;
  notice.hidden = true;
  setGenerationPending(true);
  $(".section-label").firstChild.textContent = "問題を作成しています… ";
  try {
    worker = new Worker("./generator-worker.js", { type: "module" });
    worker.onmessage = ({ data }) => {
      if (data.error) {
        finishGeneration();
        showNotice(`問題を作成できませんでした。${data.error}`);
        return;
      }
      game = createGame(difficulty, data.result.puzzle);
      saveGame();
      finishGeneration();
      showGame();
    };
    worker.onerror = event => {
      finishGeneration();
      showNotice(`問題を作成できませんでした。${event.message || "もう一度お試しください。"}`);
    };
    worker.postMessage(difficulty);
  } catch (error) {
    finishGeneration();
    showNotice(`問題を作成できませんでした。${error.message}`);
  }
}

function finishGeneration() {
  if (worker) worker.terminate();
  worker = null;
  setGenerationPending(false);
  $(".section-label").firstChild.textContent = "新しいゲーム ";
}

const photo = setupPhoto((puzzle, source) => {
  if (game && !confirm("保存されているゲームを終了し、この問題を始めますか？")) return false;
  game = createGame(source, puzzle);
  notice.hidden = true;
  saveGame();
  showGame();
  return true;
});

makeBoard();
updateMenu();
difficultyButtons.forEach(button => button.addEventListener("click", () => startGame(button.dataset.difficulty)));
function openImport(mode) {
  menu.hidden = true;
  $("#menu-button").hidden = false;
  photo.open(mode);
}
$("#photo-open").addEventListener("click", () => openImport("photo"));
$("#manual-open").addEventListener("click", () => openImport("manual"));
$("#resume").addEventListener("click", showGame);
$("#menu-button").addEventListener("click", showMenu);
$("#celebration-menu").addEventListener("click", showMenu);
$("#celebration-close").addEventListener("click", () => $("#celebration").close());
$("#celebration-save").addEventListener("click", event => {
  const button = event.currentTarget;
  const saveStatus = $("#celebration-save-status");
  button.disabled = true;
  saveStatus.textContent = "結果画像を作成しています…";
  try {
    downloadResultImage($("#celebration-message").value.trim());
    saveStatus.textContent = "PNGのダウンロードを開始しました。";
  } catch (error) {
    saveStatus.textContent = `結果を保存できませんでした。${error.message}`;
  } finally {
    button.disabled = false;
  }
});
$("#normal").addEventListener("click", () => { game.mode = "normal"; saveGame(); render(); });
$("#memo").addEventListener("click", () => { game.mode = "memo"; saveGame(); render(); });
undoButton.addEventListener("pointerdown", event => {
  if (event.button !== 0 || !event.isPrimary) return;
  cancelUndoHold();
  suppressUndoClick = false;
  undoPointerId = event.pointerId;
  undoButton.setPointerCapture(event.pointerId);
  undoHoldTimer = setTimeout(() => {
    undoHoldTimer = null;
    suppressUndoClick = true;
    if (gameScreen.hidden || document.visibilityState !== "visible" || !game.history.length) return;
    if (confirm("履歴の最初まで戻しますか？一時保存は残ります。")) {
      undoAll(game);
      saveGame();
      render();
    }
  }, 3000);
});
undoButton.addEventListener("pointermove", event => {
  if (event.pointerId !== undoPointerId || undoHoldTimer === null) return;
  const rect = undoButton.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
    cancelUndoHold();
    suppressUndoClick = true;
  }
});
undoButton.addEventListener("pointerup", event => {
  if (event.pointerId !== undoPointerId) return;
  cancelUndoHold();
  undoPointerId = null;
});
undoButton.addEventListener("pointercancel", event => {
  if (event.pointerId !== undoPointerId) return;
  cancelUndoHold();
  undoPointerId = null;
  suppressUndoClick = true;
});
undoButton.addEventListener("lostpointercapture", cancelUndoHold);
undoButton.addEventListener("contextmenu", event => event.preventDefault());
undoButton.addEventListener("click", event => {
  if (event.detail !== 0 && suppressUndoClick) {
    suppressUndoClick = false;
    return;
  }
  if (gameScreen.hidden) return;
  if (!undoMove(game)) return;
  saveGame();
  render();
});
$("#checkpoint").addEventListener("click", () => {
  if (!game.checkpoint) {
    game.checkpoint = capturePosition(game);
    if (!saveGame()) game.checkpoint = null;
  } else {
    // 復元内容の保存に失敗した場合は、元の盤面と一時保存を維持する。
    const current = capturePosition(game);
    const saved = game.checkpoint;
    applyPosition(game, saved);
    game.checkpoint = null;
    if (!saveGame()) {
      applyPosition(game, current);
      game.checkpoint = saved;
    }
  }
  render();
});
$("#delete").addEventListener("click", () => {
  if (!clearCell(game)) return;
  saveGame();
  render();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") {
    cancelUndoHold();
    cancelKeypadHold();
  }
  syncTimer();
});
window.addEventListener("pagehide", () => { cancelUndoHold(); cancelKeypadHold(); stopTimer(); });
window.addEventListener("pageshow", () => syncTimer());
document.addEventListener("keydown", event => {
  if (gameScreen.hidden || $("#celebration").open || event.altKey || event.ctrlKey || event.metaKey) return;
  if (/^[1-9]$/.test(event.key)) {
    event.preventDefault();
    inputDigit(Number(event.key));
  } else if (event.key === "Backspace" || event.key === "Delete") {
    event.preventDefault();
    $("#delete").click();
  } else if (document.activeElement?.classList.contains("cell")) {
    const row = Math.floor(game.active / 9);
    const column = game.active % 9;
    let next = game.active;
    if (event.key === "ArrowUp" && row > 0) next -= 9;
    if (event.key === "ArrowDown" && row < 8) next += 9;
    if (event.key === "ArrowLeft" && column > 0) next--;
    if (event.key === "ArrowRight" && column < 8) next++;
    if (next !== game.active) {
      event.preventDefault();
      game.active = next;
      saveGame();
      render();
      board.children[next].focus();
    }
  }
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./service-worker.js").catch(error => {
    showNotice(`オフライン機能を準備できませんでした。${error.message}`);
  });
}
