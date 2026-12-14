# MathCase guided cases — teacher guide

This is the downloadable copy of the readable [teacher answer page](teacher-guide.html). The examples formalize standard facts; they are not novelty claims.

## Test an idea, change an assumption, try again

There are ten classes. Each of two tutors can attend six. Is someone always there? Adding six and six counts a class twice when both tutors attend. Subtract the overlap once.

This counting rule is called the <a href="https://mathworld.wolfram.com/Inclusion-ExclusionPrinciple.html" rel="noreferrer">inclusion–exclusion principle</a>.

1. **Write a specific case.** One tutor attends classes 1 through 6; the other attends 5 through 10. Two classes overlap. Six plus six minus two is ten, so every class has a tutor.
2. **Try to break the idea.** Keep the first tutor's schedule. Move the other to classes 2 through 7. Five classes overlap. Six plus six minus five is seven. Classes 8, 9 and 10 have nobody. The same attendance totals did not guarantee coverage.
3. **Check the arithmetic.** On [your board](index.html#board), enter `What is 6 + 6 - 2?`, then change it to `Is 6 + 6 - 5 equal to 10?`. The answers are 10 and false: the second expression equals 7. The board checks those numbers. A person must check that the schedules really have the stated overlap.
4. **Try a changed case yourself.** The second tutor now attends classes 3 through 8. Count the overlap before checking `What is 6 + 6 - 4?`. Eight classes have a tutor.

**What is established?** The second schedule is a counterexample to “always.” The two attendance totals alone leave coverage unknown. Three arithmetic checks do not prove a rule for every schedule.

**When can you reuse it?** The same reasoning counts people in either of two clubs, provided each club counts each person once and you know how many belong to both. Reuse a saved result only for its recorded inputs, assumptions and limits. Change an input and check again; replaying an old receipt checks the old result. Three clubs need additional overlap terms.

Read the answer, steps and stated limits together. If MathCase cannot interpret or check your question, that is still unknown. See [the supported methods and their limits](../coverage.html) before choosing a test.

## Start with the hand calculation

Two squared is four. Four goes into four exactly once. Four does not go into two a whole number of times. So at n = 2 the rule fails. This disproves the unrestricted claim that a divisor of a square must divide its root. It does not show that every composite divisor fails.

## Transfer challenge

Plain statement: if a prime `p` divides `(a*b)^2`, then `p` divides `a` or `p` divides `b`.

Exact Lean proposition supplied to the checker:

```lean
∀ (p a b : Nat), p.Prime → p ∣ (a * b) ^ 2 → p ∣ a ∨ p ∣ b
```

The proof source can use this proposition in a named theorem declaration:

```lean
theorem prime_dvd_factor_of_product_square (p a b : Nat)
    (hp : p.Prime) (h : p ∣ (a * b) ^ 2) : p ∣ a ∨ p ∣ b
```

One proof:

```lean
by
  have hProduct : p ∣ a * b := hp.dvd_of_dvd_pow h
  exact hp.dvd_mul.mp hProduct
```

The first line uses primality to move from a divisor of a square to a divisor of its base. The second applies the prime-divides-product property.

Keep the square and product statements separate. For one square, if `6 ∣ n²`, then `2 ∣ n` and `3 ∣ n`; since 2 and 3 are coprime, `6 ∣ n`. But for the product statement, `a = 2` and `b = 3` give `6 ∣ a*b` while `6 ∤ a` and `6 ∤ b`. So the square-free composite example does not make 6 behave like a prime in the product step.

## Teaching notes

- Ask the learner to compare the exact Lean declaration to the words before checking a proof.
- A Lean check establishes the formal proposition under the imported Lean/Mathlib environment. It does not establish that the informal sentence was translated correctly unless a person checks that separately.
- Keep the learner's failed proofs. A rejected candidate is useful process evidence and should not be silently replaced in a report.
