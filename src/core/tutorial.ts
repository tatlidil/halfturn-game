// The three little boards that teach the game.
import { decode, type Puzzle } from './codec.ts';

const CODES = ['3333.000000000', '44347276.0001000100020002', '5533851848.0001100011000112331123311'];

export const TUTORIAL: Puzzle[] = CODES.map((c, i) => decode(`tutorial-${i + 1}`, c));
