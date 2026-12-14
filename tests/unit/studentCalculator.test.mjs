import test from "node:test";
import assert from "node:assert/strict";

import {
  evaluateCalculatorExpression,
  formatCalculatorValue,
} from "../../src/lib/studentCalculator.ts";

test("calculator handles arithmetic precedence and parentheses", () => {
  assert.equal(evaluateCalculatorExpression("2 + 3 * 4"), 14);
  assert.equal(evaluateCalculatorExpression("(2 + 3) * 4"), 20);
});

test('calculator accepts Arabic digits and pasted math symbols', () => {
  assert.equal(evaluateCalculatorExpression('٢ × (٣ + ٤) ÷ ٢'), 7);
  assert.equal(evaluateCalculatorExpression('۲٫۵ + ١٫٥'), 4);
});

test('calculator accepts scientific notation when reusing large results', () => {
  assert.equal(evaluateCalculatorExpression('1e+21 / 1e20'), 10);
  assert.equal(evaluateCalculatorExpression('2e-3 + .008'), .01);
});

test('calculator rejects unmatched closing parentheses', () => {
  assert.throws(() => evaluateCalculatorExpression('2+3)'));
  assert.throws(() => evaluateCalculatorExpression('sqrt(9))'));
});

test("calculator supports scientific functions and constants", () => {
  assert.equal(evaluateCalculatorExpression("sqrt(81) + 2^3"), 17);
  assert.equal(evaluateCalculatorExpression("sin(pi / 2)", { angleMode: "RAD" }), 1);
  assert.equal(evaluateCalculatorExpression("cos(60)", { angleMode: "DEG" }), 0.5);
});

test("calculator supports percent and absolute value", () => {
  assert.equal(evaluateCalculatorExpression("200 * 15%"), 30);
  assert.equal(evaluateCalculatorExpression("abs(-9) + 50%"), 9.5);
});

test("calculator formats floating-point results cleanly", () => {
  assert.equal(formatCalculatorValue(0.30000000000000004), "0.3");
});

test("calculator rejects unsafe or malformed expressions", () => {
  assert.throws(() => evaluateCalculatorExpression("alert(1)"));
  assert.throws(() => evaluateCalculatorExpression("2 +"));
});
