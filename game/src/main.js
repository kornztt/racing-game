// Sunset Coast Grand Prix — boot.
// One line of wiring: hand the canvas to the game. Everything else lives in
// game.js and the modules it imports.
import { Game } from './game.js';

const canvas = document.getElementById('race');
new Game(canvas);
