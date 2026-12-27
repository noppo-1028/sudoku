import { DIFFICULTIES, errorCells, isComplete, peers } from "./sudoku.js";
import { setupPhoto } from "./photo.js";

const STORAGE_KEY = "sudoku-game-v1";
const GAME_LABELS = { ...DIFFICULTIES, photo: { label: "写真" } };
const $ = selector => document.querySelector(selector);
const menu = $("#menu");
const gameScreen = $("#game");
const board = $("#board");
const keypad = $("#keypad");
const notice = $("#notice");
const status = $("#game-status");
const difficultyButtons = [...document.querySelectorAll(".difficulty")];
let game = loadGame();
let worker = null;
let lastComplete = false;

function showNotice(message) {
  notice.textContent = message;
  notice.hidden = false;
}

function validGame(value) {
  const digits = array => Array.isArray(array) && array.length === 81 &&
    array.every(number => Number.isInteger(number) && number >= 0 && number <= 9);
  return value && Object.hasOwn(GAME_LABELS, value.difficulty) &&
    digits(value.puzzle) && digits(value.values) &&
    value.puzzle.every((number, i) => !number || value.values[i] === number) &&
    Array.isArray(value.notes) && value.notes.length === 81 &&
    value.notes.every(mask => Number.isInteger(mask) && mask >= 0 && mask <= 0b111111111) &&
    Array.isArray(value.order) && value.order.length === 81 &&
    value.order.every(number => Number.isSafeInteger(number) && number >= 0) &&
    Number.isSafeInteger(value.sequence) && value.sequence >= 0 &&
    value.order.every(number => number <= value.sequence) &&
    Number.isInteger(value.active) && value.active >= 0 && value.active < 81 &&
    (value.mode === "normal" || value.mode === "memo");
}

function loadGame() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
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
  } catch (error) {
    showNotice(`途中経過を保存できませんでした。${error.message}`);
  }
}

function updateMenu() {
  $("#resume").hidden = !game;
  $("#resume").firstChild.textContent = game ? `続きから（${GAME_LABELS[game.difficulty].label}） ` : "続きから ";
}

function showMenu() {
  photo.close();
  if ($("#celebration").open) $("#celebration").close();
  gameScreen.hidden = true;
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
  const selectedValue = game.mode === "normal" ? game.values[game.active] : 0;
  const counts = Array(10).fill(0);
  for (const value of game.values) {
    if (value) counts[value]++;
  }
  $("#difficulty-label").textContent = GAME_LABELS[game.difficulty].label;
  $("#normal").setAttribute("aria-pressed", String(game.mode === "normal"));
  $("#memo").setAttribute("aria-pressed", String(game.mode === "memo"));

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
  if (!game || game.puzzle[game.active]) return;
  const index = game.active;
  if (game.mode === "memo") {
    if (game.values[index]) return;
    game.notes[index] ^= 1 << (digit - 1);
  } else {
    game.values[index] = digit;
    game.order[index] = ++game.sequence;
  }
  saveGame();
  render();
}

function startGame(difficulty) {
  if (worker) return;
  if (game && !confirm("保存されているゲームを終了し、新しいゲームを始めますか？")) return;
  notice.hidden = true;
  difficultyButtons.forEach(button => { button.disabled = true; });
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
      game = {
        difficulty,
        puzzle: data.result.puzzle,
        values: [...data.result.puzzle],
        notes: Array(81).fill(0),
        order: Array(81).fill(0),
        sequence: 0,
        active: data.result.puzzle.indexOf(0),
        mode: "normal",
      };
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
  $("#resume").disabled = false;
  $(".section-label").firstChild.textContent = "新しいゲーム ";
}

const photo = setupPhoto(puzzle => {
  if (game && !confirm("保存されているゲームを終了し、この問題を始めますか？")) return false;
  game = {
    difficulty: "photo",
    puzzle,
    values: [...puzzle],
    notes: Array(81).fill(0),
    order: Array(81).fill(0),
    sequence: 0,
    active: Math.max(0, puzzle.indexOf(0)),
    mode: "normal",
  };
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
  photo.open();
});
$("#resume").addEventListener("click", showGame);
$("#menu-button").addEventListener("click", showMenu);
$("#celebration-menu").addEventListener("click", showMenu);
$("#celebration-close").addEventListener("click", () => $("#celebration").close());
$("#normal").addEventListener("click", () => { game.mode = "normal"; saveGame(); render(); });
$("#memo").addEventListener("click", () => { game.mode = "memo"; saveGame(); render(); });
$("#delete").addEventListener("click", () => {
  if (game.puzzle[game.active]) return;
  if (game.mode === "memo") game.notes[game.active] = 0;
  else {
    game.values[game.active] = 0;
    game.order[game.active] = 0;
  }
  saveGame();
  render();
});
document.addEventListener("keydown", event => {
  if (gameScreen.hidden || event.altKey || event.ctrlKey || event.metaKey) return;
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
