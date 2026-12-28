// Runs each examples/verification script as a user would and checks it exits
// 0, which each script does only when the verifier reports the verdicts its
// scenario documents. The scripts import the built packages, so build first.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const dir = fileURLToPath(new URL('../examples/verification/', import.meta.url));
const scripts = readdirSync(dir).filter((name) => /^\d\d-.*\.mjs$/.test(name)).sort();

test('the four verification scenarios are present', () => {
  assert.deepEqual(scripts, [
    '01-valid-document.mjs',
    '02-incorrect-stated-metric.mjs',
    '03-tampered-receipt.mjs',
    '04-document-signature-failure.mjs',
  ]);
});

for (const script of scripts) {
  test(`${script} reports its documented verdicts`, () => {
    const run = spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 0, `${script} exited ${run.status}\n${run.stdout}\n${run.stderr}`);
    assert.equal(run.stderr, '');
  });
}

test('the Agave debt section describes its single annual row as an illustration', () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
  const text = read('../examples/Agave-Court-Apts-Scottsdale-AZ.uwx.md');
  const start = text.indexOf('## Debt Structure {#debt_structure}');
  const fence = text.indexOf('```json uw:section=debt_structure', start);
  assert.ok(start >= 0 && fence > start);
  const prose = text.slice(start, fence);
  const body = text.slice(text.indexOf('\n', fence) + 1, text.indexOf('\n```', fence));
  const debt = JSON.parse(body);
  const [row] = debt.scheduled_service;

  // The stated row, in whole currency units: a full 30/360 year of interest on
  // the opening balance, and a total equal to the stated annual debt service.
  assert.equal(debt.scheduled_service.length, 1);
  assert.equal(debt.amortization_months, 360);
  assert.equal(row.segments[0].principal * Math.round(row.segments[0].annual_rate * 10000) / 10000, row.interest);
  assert.equal(row.interest + row.scheduled_principal, debt.annual_debt_service);

  // The prose says what the row is and what a monthly schedule would show.
  assert.match(prose, /illustration/);
  assert.match(prose, /one annual row/);
  assert.match(prose, /360-month/);
  for (const figure of ['$1,428,000', '$289,458', '$1,717,458', '$1,717,458.38', '$1,419,974.30', '$297,484.09', '$8,025.70']) {
    assert.ok(prose.includes(figure), `debt section prose does not state ${figure}`);
  }

  // The published copies stay copies.
  assert.equal(read('../examples/verification/deal.uwx.md'), text);
  assert.ok(read('../examples/verification/deal.wrong-cap-rate.uwx.md').includes(prose));
});

// A section's prose (heading to fence) and its JSON block.
function section(text, id, heading) {
  const start = text.indexOf(heading);
  const fence = text.indexOf(`\`\`\`json uw:section=${id}`, start);
  assert.ok(start >= 0 && fence > start, `${id} section not found`);
  const body = text.slice(text.indexOf('\n', fence) + 1, text.indexOf('\n```', fence));
  return { prose: text.slice(start, fence), block: body, data: JSON.parse(body) };
}

const PARKVIEW_COPIES = [
  '../examples/Parkview-Apts-Glendale-AZ.uwx.md',
  '../examples/parkview-reviewed.uwx.md',
  '../conformance/documents/fixtures/02-full-multifamily.uwx.md',
  '../conformance/documents/malformed/57-yaml-nested-under-scalar.uwx.md',
  '../conformance/institution-config/24-automatic-adjacent/record.uwx.md',
];

test('the Parkview loan is shown as an exception to one set of sizing limits', () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
  const text = read(PARKVIEW_COPIES[0]);
  const debt = section(text, 'debt_structure', '## Debt Structure {#debt_structure}');
  const d = debt.data;
  const sizing = d.sizing_metrics;

  // Year 1 is interest only; the amortizing figure is the sizing figure.
  assert.equal(d.loan_amount, 5040000);
  assert.equal(d.annual_debt_service, 296100);
  assert.equal(d.annual_debt_service, d.loan_amount * d.interest_rate);
  assert.equal(d.amortizing_sizing_annual_debt_service, 357762.04);
  assert.equal(d.monthly_debt_service, 29813.5);
  assert.equal(d.balloon_payment_est, 4762722);
  assert.deepEqual(sizing.dscr_noi, [
    { value: 1.109, dscr_debt_service: 'amortizing-constant' },
    { value: 1.34, dscr_debt_service: 'actual' },
  ]);

  // One set of limits; the smallest maximum governs and the loan is over it.
  assert.equal(sizing.max_loan_at_ltv, 5040000);
  assert.equal(sizing.max_loan_at_dscr, 4470101);
  assert.equal(sizing.max_loan_at_debt_yield, 4407056);
  assert.equal(sizing.binding_constraint, 'debt_yield_noi');
  assert.equal(Math.min(sizing.max_loan_at_ltv, sizing.max_loan_at_dscr, sizing.max_loan_at_debt_yield), sizing.max_loan_at_debt_yield);
  assert.equal(sizing.headroom_ltv_bps, 0);
  assert.equal(sizing.headroom_dscr, -0.141);
  assert.equal(sizing.headroom_debt_yield_bps, -113);
  for (const words of ['exception', "this example's limits", '70%', '1.25x', '9%', '$296,100', '$357,762.04', '$29,813.50',
    '1.109x', '1.340x', '$5,040,000', '$4,470,101', '$4,407,056', '$632,944', '-0.141x', '-113']) {
    assert.ok(debt.prose.includes(words), `debt section prose does not state ${words}`);
  }

  const prelim = section(text, 'preliminary_sizing', '## Preliminary Sizing').data;
  assert.deepEqual(prelim.constraints, [
    { test: 'max_ltv', limit: 0.7, max_loan: 5040000 },
    { test: 'min_dscr', limit: 1.25, max_loan: 4470101 },
    { test: 'min_debt_yield', limit: 0.09, max_loan: 4407056 },
  ]);
  assert.equal(prelim.governing_constraint, 'debt_yield');
  assert.equal(prelim.max_supportable_loan, 4407056);
  assert.equal(prelim.proposed_within_constraints, false);
  assert.equal(prelim.proposed_loan - prelim.max_supportable_loan, 632944);
  assert.equal(prelim.shortfall, 632944);

  // The stress section's own levels are named as floors, not as sizing limits.
  const stress = section(text, 'stress_tests', '## Stress Tests {#stress_tests}');
  assert.match(stress.prose, /stress floors/);
  for (const s of stress.data.scenarios) {
    assert.equal(s.resulting_debt_service, 357762.04);
    assert.equal(s.minimum_dscr_threshold, 1);
    assert.equal(s.minimum_debt_yield_threshold, 0.07);
  }

  // The hold: each year's cash flow is NOI less that year's debt service, and
  // the sale repays the balance the schedule leaves.
  const dcf = section(text, 'dcf', '## DCF & Hold Period {#dcf}');
  const years = dcf.data.annual_cash_flows;
  assert.deepEqual(years.map((y) => y.annual_debt_service), [296100, 357762.04, 357762.04, 357762.04, 357762.04]);
  for (const y of years) {
    assert.equal(Math.round((y.net_operating_income - y.annual_debt_service) * 100), Math.round(y.net_cash_flow_levered * 100));
  }
  const exit = dcf.data.exit_analysis;
  assert.equal(years[4].loan_balance_eoy, 4762722);
  assert.equal(exit.loan_balance_at_exit, 4762722);
  assert.ok(Math.abs(exit.net_proceeds_to_equity - (exit.exit_value_net - exit.loan_balance_at_exit)) < 0.01);
  assert.equal(exit.net_proceeds_to_equity, 2854126.64);
  assert.equal(dcf.data.returns.levered_irr, 0.0657);
  assert.equal(dcf.data.returns.equity_multiple, 1.35);
  for (const words of ['6.57%', '1.35x', '$4,762,722', '$2,854,126.64']) {
    assert.ok(dcf.prose.includes(words), `DCF prose does not state ${words}`);
  }
  assert.match(text, /^ {2}irr_projected: +0\.0657$/m);

  // The published copies carry the same debt, stress and hold blocks. The
  // conformance copies differ from the example by one line, which states the
  // loan-to-value basis; every figure is the same.
  const figures = (block) => block.replace('  "ltv_basis": "purchase-price",\n', '');
  for (const rel of PARKVIEW_COPIES.slice(1)) {
    const copy = read(rel);
    const copyDebt = section(copy, 'debt_structure', '## Debt Structure {#debt_structure}');
    assert.equal(figures(copyDebt.block), figures(debt.block), `${rel} does not carry the debt block`);
    assert.ok(copy.includes(stress.block), `${rel} does not carry the stress block`);
    assert.ok(copy.includes(dcf.block), `${rel} does not carry the hold block`);
    assert.ok(copy.includes(debt.prose), `${rel} does not carry the debt prose`);
  }
  const lite = read('../examples/Parkview-Apts-Glendale-AZ.uw.md');
  assert.ok(lite.includes('$357,762.04'));
  assert.ok(lite.includes('$296,100'));
  assert.ok(!lite.includes('$357,612'));
});

for (const name of ['Parkview-Apts-Glendale-AZ.uwx.md', 'parkview-reviewed.uwx.md']) {
  test(`${name} checks ten evidenced metrics and exposes missing in-place inputs and malformed hashes`, () => {
    const file = fileURLToPath(new URL(`../examples/${name}`, import.meta.url));
    const run = spawnSync(process.execPath, ['01-valid-document.mjs', file], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 1, `${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /Validation: errors \([1-9][0-9]* errors, 0 warnings\)/);
    assert.match(run.stdout, /^FAILED$/m);
    assert.equal(run.stderr, '');
    assert.match(run.stdout, /Stated metrics: 10 verified, 0 failed, 2 unverifiable/);
    assert.match(run.stdout, /quick_metrics\.ltv: stated 0\.7, recomputed 0\.7 -> verified/);
    assert.match(run.stdout, /debt_structure\.sizing_metrics\.ltv: stated 0\.7, recomputed 0\.7 -> verified/);
  });
}
