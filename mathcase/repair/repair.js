'use strict';

const cases = [
  {
    name: 'Divisibility',
    before: 'p is prime and divides n².',
    after: 'p is positive and divides n².',
    goal: 'Must p divide n?',
    labels: ['p', 'n'], start: [3, 6], example: [4, 2],
    range: 'Use whole numbers from 1 to 9,999.',
    depends: 'By Euclid’s lemma, a prime dividing a product must divide at least one factor. Here both factors are n. An arbitrary positive divisor can split across the factors.',
    survives: 'If p divides n, it divides n². Multiply n = p × k by n. This direction never uses primality.',
    fix: 'For the square root of two proof, set p = 2. An odd number has an odd square, so an even square must have an even root.',
    facts([p, n]) {
      return [n * n % p === 0, n % p === 0,
        'Dividing ' + n * n + ' by ' + p + ' leaves remainder ' + (n * n % p) +
        '. Dividing ' + n + ' by ' + p + ' leaves remainder ' + (n % p) + '.'];
    },
  },
  {
    name: 'Order',
    before: 'a < b and b ≤ c.',
    after: 'a ≤ b and b ≤ c.',
    goal: 'Must a be less than c?',
    labels: ['a', 'b', 'c'], start: [2, 3, 4], example: [5, 5, 5],
    range: 'Use whole numbers from 1 to 9,999.',
    depends: 'Concluding a < c uses the strict step from a to b. Removing it allows the endpoints to meet.',
    survives: 'The conclusion a ≤ c still follows by transitivity. Consequently c − a is nonnegative.',
    fix: 'Keep either comparison strict. Both orders of the strict and weak steps give a < c.',
    facts([a, b, c]) {
      const pair = (x, y) => x + (x < y ? ' < ' : x > y ? ' > ' : ' = ') + y;
      return [a <= b && b <= c, a < c,
        pair(a, b) + ' and ' + pair(b, c) + '. Comparing the endpoints gives ' + pair(a, c) + '.'];
    },
  },
  {
    name: 'Finite sets',
    before: 'A ⊆ B and |A| = |B|.',
    after: 'A ⊆ B and |A| ≤ |B|.',
    goal: 'Must A equal B?',
    labels: ['A', 'B'], start: [5, 5], example: [5, 7],
    range: 'Select the members of each set. |A| counts the members of A. Either set may be empty.',
    depends: 'Equal size rules out any extra element of B. A bound on the size of A allows extras.',
    survives: 'The intersection A ∩ B is still A. Every member of A belongs to B.',
    fix: 'With A ⊆ B, it suffices to require |B| ≤ |A|. Any extra member of B would make it strictly larger than A.',
    facts([a, b]) {
      const size = mask => mask.toString(2).replaceAll('0', '').length;
      const describe = mask => '{' + [1, 2, 3, 4].filter(x => mask & (1 << (x - 1))).join(', ') + '}';
      return [(a & b) === a && size(a) <= size(b), a === b,
        'A = ' + describe(a) + ', B = ' + describe(b) + '. ' +
        ((a & b) !== a ? 'A has elements outside B.' : 'B has ' + (size(b) - size(a)) + ' extra elements.')];
    },
  },
];

function check(index, values) {
  const current = cases[index];
  const sets = index === 2;
  if (values.length !== current.labels.length ||
      !values.every(n => Number.isInteger(n) && n >= (sets ? 0 : 1) && n <= (sets ? 15 : 9999))) {
    return ['invalid', 'Check your input', current.range];
  }
  const [premises, goal, reason] = current.facts(values);
  if (!premises) return ['outside', 'The changed assumptions fail', reason];
  if (goal) return ['holds', 'The conclusion holds for this example', reason];
  return ['break', 'Counterexample found', reason];
}

function setup() {
  const get = id => document.getElementById(id);
  const tabs = [...document.querySelectorAll('.subjects button')];
  const form = document.querySelector('form');
  let index = 0;
  let values = [];

  function result() {
    const [type, label, reason] = check(index, values);
    get('result').dataset.type = type;
    get('outcome').textContent = label;
    get('reason').textContent = reason;
    get('result').hidden = false;
  }

  function draw(initial) {
    values = initial.slice();
    get('fields').replaceChildren();
    get('result').hidden = true;
    cases[index].labels.forEach((name, i) => {
      if (index === 2) {
        const row = document.createElement('div');
        row.className = 'set';
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', 'Set ' + name);
        const title = document.createElement('strong');
        title.textContent = name;
        row.append(title);
        for (let j = 0; j < 4; j++) {
          const choice = document.createElement('button');
          choice.type = 'button';
          choice.textContent = String(j + 1);
          const update = () => choice.setAttribute('aria-pressed', String(Boolean(values[i] & (1 << j))));
          choice.addEventListener('click', () => {
            values[i] ^= 1 << j;
            update();
            get('result').hidden = true;
          });
          update();
          row.append(choice);
        }
        get('fields').append(row);
      } else {
        const label = document.createElement('label');
        label.textContent = name;
        const input = document.createElement('input');
        input.autocomplete = 'off';
        input.inputMode = 'numeric';
        input.value = String(values[i]);
        input.setAttribute('aria-describedby', 'range');
        input.addEventListener('input', () => {
          values[i] = /^[1-9][0-9]{0,3}$/.test(input.value) ? Number(input.value) : NaN;
          get('result').hidden = true;
        });
        label.append(input);
        get('fields').append(label);
      }
    });
  }

  function select(i) {
    index = i;
    const current = cases[i];
    tabs.forEach((tab, k) => tab.setAttribute('aria-pressed', String(k === i)));
    get('case').textContent = '0' + (i + 1) + ' / ' + current.name;
    for (const key of ['before', 'after', 'goal', 'range', 'depends', 'survives', 'fix']) {
      get(key).textContent = current[key];
    }
    document.querySelector('details').open = false;
    draw(current.start);
  }

  tabs.forEach((tab, i) => tab.addEventListener('click', () => select(i)));
  form.addEventListener('submit', event => {
    event.preventDefault();
    result();
  });
  get('show').addEventListener('click', () => {
    draw(cases[index].example);
    result();
  });
  select(0);
  get('activity').hidden = false;
}

if (typeof module !== 'undefined') module.exports = { check };
if (typeof document !== 'undefined') setup();
