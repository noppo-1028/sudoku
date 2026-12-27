import { DIFFICULTIES, errorCells, isComplete, peers, createGame, enterDigit, clearCell, undoMove, undoAll, capturePosition, applyPosition, formatElapsed } from "./sudoku.js";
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
let game = loadGame();
let worker = null;
let lastComplete = false;
let timerStartedAt = null;
let timerInterval = null;
let undoHoldTimer = null;
let undoPointerId = null;
let suppressUndoClick = false;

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
    (value.checkpoint === null || validPosition(value.checkpoint, value.puzzle));
}

function loadGame() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    if (parsed && typeof parsed === "object") {
      if (!Object.hasOwn(parsed, "history")) parsed.history = [];
      if (!Object.hasOwn(parsed, "elapsedMs")) parsed.elapsedMs = 0;
      if (!Object.hasOwn(parsed, "checkpoint")) parsed.checkpoint = null;
    }
    if (!validGame(parsed)) throw new Error("保存データの形式が正しくありません。");
    return parsed;
  } catch (error) {
    showNotice(`途中経過を読み込めませんでした。${error.message}`);
    return null;
  }
}

function saveGame() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(game));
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

function updateElapsed() {
  const now = performance.now();
  game.elapsedMs += Math.max(0, now - timerStartedAt);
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
}

function showMenu() {
  cancelUndoHold();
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
  lastComplete = isComplete(game);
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
    button.addEventListener("click", () => inputDigit(digit));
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
    button.setAttribute("aria-label", `${digit}を入力${complete ? "、盤面に9個以上" : ""}`);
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
      status.setAttribute("role", "alert");
      $("#celebration").showModal();
    }
  } else {
    status.setAttribute("role", "status");
    status.textContent = errors.size ? "赤い数字が重複しています" : game.mode === "memo" ? "メモモード" : "";
  }
  lastComplete = complete;
}

function inputDigit(digit) {
  if (!game || !enterDigit(game, digit)) return;
  saveGame();
  render();
}

function startGame(difficulty) {
  if (worker) return;
  if (game && !confirm("保存されているゲームを終了し、新しいゲームを始めますか？")) return;
  notice.hidden = true;
  difficultyButtons.forEach(button => { button.disabled = true; });
  importButtons.forEach(button => { button.disabled = true; });
  $("#resume").disabled = true;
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
  difficultyButtons.forEach(button => { button.disabled = false; });
  importButtons.forEach(button => { button.disabled = false; });
  $("#resume").disabled = false;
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
$("#photo-open").addEventListener("click", () => {
  menu.hidden = true;
  $("#menu-button").hidden = false;
  photo.open("photo");
});
$("#manual-open").addEventListener("click", () => {
  menu.hidden = true;
  $("#menu-button").hidden = false;
  photo.open("manual");
});
$("#resume").addEventListener("click", showGame);
$("#menu-button").addEventListener("click", showMenu);
$("#celebration-menu").addEventListener("click", showMenu);
$("#celebration-close").addEventListener("click", () => $("#celebration").close());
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
  if (document.visibilityState !== "visible") cancelUndoHold();
  syncTimer();
});
window.addEventListener("pagehide", () => { cancelUndoHold(); stopTimer(); });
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
