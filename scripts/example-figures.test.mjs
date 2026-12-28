// Producer-side arithmetic audit, deliberately independent of @uwmd libraries.
// This does not add normative verifier obligations. Run with examples:verification.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import { inflateRawSync } from 'node:zlib';

const root = fileURLToPath(new URL('../', import.meta.url));
const sum = (a) => a.reduce((s, x) => s + x, 0);
const amount = (x) => (typeof x === 'number' ? x : (x?.value ?? x?.total ?? 0));
const payment = (p, r, n) => (r ? (p * (r / 12)) / (1 - (1 + r / 12) ** -n) : p / n);
const balance = (p, r, n, paid) => {
  const m = payment(p, r, n);
  for (let i = 0; i < paid; i++) p += (p * r) / 12 - m;
  return p;
};
const npv = (flows, rate) => sum(flows.map((v, i) => v / (1 + rate) ** i));
const irr = (flows) => {
  let low = -0.9999;
  let high = 1;
  while (npv(flows, high) > 0) high *= 2;
  for (let i = 0; i < 160; i++) {
    const mid = (low + high) / 2;
    if (npv(flows, mid) > 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
};
function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  )) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p);
    else yield p;
  }
}
// Read the ZIP central directory ourselves; no package decoder or financial library.
function zipMembers(bytes) {
  let end = bytes.length - 22;
  while (end >= 0 && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  assert.ok(end >= 0, 'ZIP end record');
  let at = bytes.readUInt32LE(end + 16);
  const entries = [];
  for (let i = 0; i < bytes.readUInt16LE(end + 10); i++) {
    assert.equal(bytes.readUInt32LE(at), 0x02014b50);
    const method = bytes.readUInt16LE(at + 10);
    const size = bytes.readUInt32LE(at + 20);
    const nameLen = bytes.readUInt16LE(at + 28);
    const extra = bytes.readUInt16LE(at + 30);
    const comment = bytes.readUInt16LE(at + 32);
    const name = bytes.subarray(at + 46, at + 46 + nameLen).toString();
    const local = bytes.readUInt32LE(at + 42);
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const compressed = bytes.subarray(start, start + size);
    assert.ok(method === 0 || method === 8, `ZIP method ${method}`);
    entries.push([name, (method === 8 ? inflateRawSync(compressed) : compressed).toString()]);
    at += 46 + nameLen + extra + comment;
  }
  return entries;
}
const documents = [];
for (const file of files(join(root, 'examples'))) {
  const name = relative(root, file);
  if (/\.uw(?:x|part)?\.md$/.test(name)) documents.push([name, readFileSync(file, 'utf8')]);
  if (name.endsWith('.zip'))
    for (const [member, text] of zipMembers(readFileSync(file))) {
      if (/\.uw(?:x|part)?\.md$/.test(member)) documents.push([`${name}!${member}`, text]);
    }
}
function blocks(text) {
  const annotated = [...text.matchAll(/```json uw:section=([^\s]+)[^\n]*\n(.*?)\n```/gs)].map(
    (m) => ({ id: m[1], raw: m[2], data: JSON.parse(m[2]) })
  );
  const view = text.match(/```json\n(.*?)\n```/s);
  if (!annotated.length && view)
    annotated.push({ id: 'document_facts', raw: view[1], data: JSON.parse(view[1]) });
  return annotated;
}
// Last *written* digit, including trailing zeros. Integer currency is to $1.
// Binary64 evaluation noise is bounded separately.
function tokens(raw) {
  const result = new Map();
  let i = 0;
  function ws() {
    while (/\s/.test(raw[i] ?? '') && i < raw.length) i++;
  }
  function value(path) {
    ws();
    if (raw[i] === '{') {
      i++;
      ws();
      while (raw[i] !== '}') {
        const start = i;
        i++;
        while (raw[i] !== '"' || raw[i - 1] === '\\') i++;
        const key = JSON.parse(raw.slice(start, ++i));
        ws();
        i++;
        value(path ? `${path}.${key}` : key);
        ws();
        if (raw[i] !== ',') break;
        i++;
        ws();
      }
      i++;
      return;
    }
    if (raw[i] === '[') {
      i++;
      ws();
      let n = 0;
      while (raw[i] !== ']') {
        value(`${path}[${n++}]`);
        ws();
        if (raw[i] !== ',') break;
        i++;
      }
      i++;
      return;
    }
    if (raw[i] === '"') {
      i++;
      while (raw[i] !== '"' || raw[i - 1] === '\\') i++;
      i++;
      return;
    }
    const m = raw.slice(i).match(/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
    if (m) {
      result.set(path, m[0]);
      i += m[0].length;
    } else {
      while (i < raw.length && !/[,}\]\s]/.test(raw[i])) i++;
    }
  }
  value('');
  return result;
}
const failures = [];
const coverage = {};
const unresolved = {};
function audit(name, text) {
  const bs = blocks(text);
  const sections = Object.fromEntries(bs.map((b) => [b.id, b.data]));
  const used = new Set();
  const numeric = new Map();
  for (const b of bs)
    for (const [k, v] of tokens(b.raw)) if (!k.startsWith('_meta.')) numeric.set(`${b.id}.${k}`, v);
  const frontmatter = text.match(/^---\n(.*?)\n---/s)?.[1] ?? '';
  for (const m of frontmatter.matchAll(/^([ ]*)([a-z_]+):[ ]+(-?\d+(?:\.\d+)?)(?=[ ]*(?:#.*)?$)/gm))
    numeric.set(`@frontmatter.${m[2]}`, m[3]);
  const lite = new Map();
  for (const m of text.matchAll(/^[-*] .*?: ([^<\n]+)<!-- uw:([a-z_.]+)[^>]*-->/gm)) {
    const token = m[1].trim().replaceAll(',', '').replace(/[$%]/g, '');
    if (/^-?\d+(?:\.\d+)?$/.test(token)) {
      numeric.set(`@lite.${m[2]}`, m[1].trim());
      lite.set(m[2], Number(token) * (m[1].includes('%') ? 0.01 : 1));
    }
  }
  function check(path, actual, expected, tolerance) {
    if (actual === undefined || actual === null) return;
    used.add(path);
    const token = numeric.get(path) ?? String(actual);
    const parts = token.toLowerCase().split('e');
    const quantum = 10 ** (Number(parts[1] ?? 0) - (parts[0].split('.')[1]?.length ?? 0));
    const tol = tolerance ?? quantum;
    if (
      !Number.isFinite(expected) ||
      Math.abs(actual - expected) > tol + Math.abs(expected) * 2e-14
    )
      failures.push(`${name}: ${path}: ${actual} != ${expected} (last digit ${tol})`);
  }
  function ck(id, key, expected, tolerance) {
    check(`${id}.${key}`, get(sections[id], key), expected, tolerance);
  }
  function get(obj, path) {
    return path
      .replaceAll('[', '.')
      .replaceAll(']', '')
      .split('.')
      .reduce((o, k) => o?.[k], obj);
  }
  function expenseTotal(e, prefix) {
    const leaves = Object.entries(e ?? {}).filter(
      ([k]) => !/^(?:total|expense_|management_fee_pct|operating_ex_reserves$|vs_)|_ratio$/.test(k)
    );
    for (const [key, v] of leaves)
      if (v && typeof v === 'object' && 'total' in v) {
        check(
          `${prefix}.${key}.total`,
          v.total,
          sum(
            Object.entries(v)
              .filter(([k, x]) => k !== 'total' && typeof x === 'number')
              .map(([, x]) => x)
          )
        );
      }
    return sum(leaves.map(([, v]) => amount(v)));
  }
  // The operating table is an independent second representation: foot its
  // signed columns rather than trusting either its bold totals or the JSON.
  const operatingTable = text.match(
    /\| Line Item \| T-12 Actual \| UW \| Variance \| Note \|\n(.*?)(?=\n\n)/s
  )?.[1];
  if (operatingTable) {
    const money = (cell) => {
      const token = cell.replaceAll('*', '').trim();
      if (!token.includes('$')) return null;
      const value = Number(token.replace(/[^0-9.]/g, ''));
      return token.includes('(') ? -value : value;
    };
    const rows = operatingTable
      .split('\n')
      .filter((line) => line.startsWith('|') && !line.startsWith('|---'))
      .map((line) =>
        line
          .split('|')
          .slice(1, -1)
          .map((cell) => cell.replaceAll('*', '').trim())
      );
    const egiIndex = rows.findIndex((row) => row[0] === 'EGI');
    const expenseIndex = rows.findIndex((row) => row[0] === 'Total OpEx');
    const noiIndex = rows.findIndex((row) => row[0] === 'NOI');
    for (const column of [1, 2]) {
      const income = sum(rows.slice(0, egiIndex).map((row) => money(row[column]) ?? 0));
      const expenses = sum(
        rows.slice(egiIndex + 1, expenseIndex).map((row) => money(row[column]) ?? 0)
      );
      if (
        Math.abs(money(rows[egiIndex][column]) - income) > 1 ||
        Math.abs(money(rows[expenseIndex][column]) - expenses) > 1 ||
        Math.abs(money(rows[noiIndex][column]) - income - expenses) > 1
      )
        failures.push(`${name}: operating table column ${column} does not foot`);
    }
    for (const row of rows) {
      const variance = money(row[3]);
      if (variance !== null && Math.abs(variance - (money(row[2]) - money(row[1]))) > 1)
        failures.push(`${name}: operating table variance for ${row[0]}`);
    }
  }
  const p = sections.property ?? {};
  const roll = sections.rent_roll ?? {};
  const model = sections.noi_model;
  const units = p.total_units ?? p.rentable_units ?? p.keys ?? p.total_sites ?? roll.total_units;
  const area =
    p.total_nra_sqft ??
    p.rentable_square_feet ??
    p.gross_leasable_area ??
    p.net_rentable_square_feet;
  for (const id of ['noi_model', 'operating_statement']) {
    const s = sections[id];
    if (!s) continue;
    if (s.expenses && Object.keys(s.expenses).length > 1)
      ck(id, 'expenses.total_operating_expenses', expenseTotal(s.expenses, `${id}.expenses`));
    const inc = s.income;
    if (inc) {
      if (inc.other_income?.breakdown)
        ck(id, 'income.other_income.value', sum(Object.values(inc.other_income.breakdown)));
      if (inc.other_income?.total !== undefined)
        ck(
          id,
          'income.other_income.total',
          sum(
            Object.entries(inc.other_income)
              .filter(([k]) => k !== 'total')
              .map(([, v]) => v)
          )
        );
      const incomeKeys = Object.keys(inc).filter(
        (k) => !['total_revenue', 'effective_gross_income', 'vacancy_pct'].includes(k)
      );
      const total = sum(
        incomeKeys.map(
          (k) => amount(inc[k]) * (/vacancy|concession|loss_to_lease/.test(k) ? -1 : 1)
        )
      );
      if (incomeKeys.length) {
        ck(id, 'income.effective_gross_income', total);
        ck(id, 'income.total_revenue', total);
      }
      const egi = inc.effective_gross_income ?? inc.total_revenue ?? total;
      const expenses =
        s.expenses?.total_operating_expenses ?? expenseTotal(s.expenses, `${id}.expenses`);
      ck(id, 'net_operating_income', egi - expenses);
      ck(id, 'stated_noi', egi - expenses);
      ck(id, 'expense_ratio', expenses / egi);
      ck(id, 'expenses.expense_ratio', expenses / egi);
      ck(id, 'noi_margin', s.net_operating_income / egi);
      ck(id, 'noi_per_unit', s.net_operating_income / units);
      ck(id, 'noi_per_sqft', s.net_operating_income / area);
      ck(id, 'noi_per_sf', s.net_operating_income / area);
      ck(id, 'expenses.expense_per_unit', expenses / units);
      ck(id, 'expenses.expense_per_sqft', expenses / area);
      for (const [key, v] of Object.entries(s.expenses ?? {}))
        if (v && typeof v === 'object') {
          ck(id, `expenses.${key}.per_unit`, v.value / units);
          ck(id, `expenses.${key}.rate_pct`, v.value / egi);
        }
      if (s.income.vacancy_credit_loss?.rate_applied)
        ck(
          id,
          'income.vacancy_credit_loss.value',
          amount(inc.gross_potential_rent) * inc.vacancy_credit_loss.rate_applied
        );
      if (s.reconciles_to_noi_model) {
        ck(id, 'income.total_revenue', model.income.effective_gross_income);
        ck(id, 'net_operating_income', model.net_operating_income);
        ck(id, 'expenses.total_operating_expenses', model.expenses.total_operating_expenses);
      }
    }
  }
  const noi = model?.net_operating_income;
  const debt = sections.debt_structure ?? {};
  const val = sections.valuation ?? {};
  const price = val.purchase_price ?? sections.sources_uses?.uses?.purchase_price;
  const loan = debt.loan_amount;
  const ds = debt.annual_debt_service;
  const rate = debt.interest_rate ?? debt.all_in_rate_at_close;
  const months = debt.amortization_months ?? debt.amortization_years * 12;
  const io = debt.io_period_months ?? debt.io_months ?? 0;
  if (loan && rate && (months || io >= 12 || debt.amortization === 'interest_only')) {
    // Agave explicitly labels its supplied row an annual posting illustration.
    if (!debt.scheduled_service) {
      ck(
        'debt_structure',
        'annual_debt_service',
        (io >= 12 && !debt._notes?.includes('year 3')) || debt.amortization === 'interest_only'
          ? loan * rate
          : payment(loan, rate, months) * 12
      );
    }
    ck('debt_structure', 'amortizing_sizing_annual_debt_service', payment(loan, rate, months) * 12);
    ck('debt_structure', 'monthly_debt_service', payment(loan, rate, months));
  }
  if (noi !== undefined && price) {
    for (const key of ['going_in_cap_rate', 'cap_rate']) ck('valuation', key, noi / price);
    ck('valuation', 'gross_rent_multiplier', price / roll.gross_potential_rent_annual);
    for (const [key, den] of [
      ['purchase_price_per_unit', units],
      ['price_per_unit', units],
      ['purchase_price_per_sqft', area],
      ['price_per_sf', area],
      ['price_per_nrsf', area],
      ['price_per_key', p.keys],
      ['price_per_bed', p.total_beds],
      ['price_per_site', p.total_sites],
    ])
      ck('valuation', key, price / den);
    ck('debt_structure', 'underwritten_noi', noi);
    ck(
      'debt_structure',
      'ltv',
      loan / (debt.ltv_basis === 'underwritten-value' ? val.underwritten_value : price)
    );
    const eq = sections.sources_uses?.equity_metrics?.equity_total;
    ck('valuation', 'ltv', loan / price);
    ck('valuation', 'cash_on_cash', (noi - ds) / eq);
    for (const [i, s] of (debt.sizing_metrics?.dscr_noi ?? []).entries())
      ck(
        'debt_structure',
        `sizing_metrics.dscr_noi[${i}].value`,
        noi /
          (s.dscr_debt_service === 'amortizing-constant'
            ? (debt.amortizing_sizing_annual_debt_service ?? ds)
            : months && io === 0 && rate && !debt.scheduled_service
              ? payment(loan, rate, months) * 12
              : ds)
      );
    for (const [i] of (debt.sizing_metrics?.debt_yield_noi ?? []).entries())
      ck('debt_structure', `sizing_metrics.debt_yield_noi[${i}].value`, noi / loan);
    const sizing = sections.preliminary_sizing;
    const sizingService = debt._notes?.includes('Monthly level payments')
      ? payment(loan, rate, months) * 12
      : (debt.amortizing_sizing_annual_debt_service ?? ds);
    if (sizing?.constraints && sizing.sizing_basis?.noi_underwritten) {
      ck('preliminary_sizing', 'sizing_basis.noi_underwritten', noi);
      ck('preliminary_sizing', 'sizing_basis.annual_debt_constant', sizingService / loan);
      for (const [i, c] of sizing.constraints.entries())
        ck(
          'preliminary_sizing',
          `constraints[${i}].max_loan`,
          c.test === 'max_ltv'
            ? sizing.sizing_basis.value_basis * c.limit
            : c.test === 'min_dscr'
              ? noi / c.limit / (sizingService / loan)
              : noi / c.limit
        );
      const max = Math.min(...sizing.constraints.map((c) => c.max_loan));
      ck('preliminary_sizing', 'max_supportable_loan', max);
      ck('preliminary_sizing', 'cushion', max - loan);
      ck('preliminary_sizing', 'shortfall', loan - max);
    }
  }
  const su = sections.sources_uses;
  if (su) {
    const total = (o) =>
      sum(
        Object.entries(o ?? {})
          .filter(([k]) => k !== 'total')
          .map(([k, v]) => (k === 'escrows' ? sum(v.map((e) => e.upfront)) : amount(v)))
      );
    if (su.sources) {
      ck('sources_uses', 'sources.total', total(su.sources));
      ck('sources_uses', 'total_sources', total(su.sources));
    }
    if (su.uses) {
      ck('sources_uses', 'uses.total', total(su.uses));
      ck('sources_uses', 'total_uses', total(su.uses));
      ck('sources_uses', 'total_project_cost', total(su.uses));
    }
    if (su.uses?.closing_costs?.total)
      ck('sources_uses', 'uses.closing_costs.total', total(su.uses.closing_costs));
    const eq = su.equity_metrics?.equity_total;
    const cost = su.total_project_cost ?? su.total_uses ?? su.uses?.total;
    for (const [k, x] of Object.entries({
      equity_pct_of_cost: eq / cost,
      equity_per_unit: eq / units,
      equity_per_sqft: eq / area,
      loan_to_cost: loan / cost,
    }))
      ck('sources_uses', `equity_metrics.${k}`, x);
  }
  if (roll.unit_mix_summary) {
    const mix = roll.unit_mix_summary;
    ck('property', 'total_nra_sqft', sum(mix.map((x) => x.count * x.avg_sqft)));
    const occupied = mix.map((x) => Math.round(x.count * x.occupancy_pct));
    const contractual = sum(mix.map((x) => x.count * x.avg_rent_inplace));
    const market = sum(mix.map((x) => x.count * x.avg_rent_market));
    ck('rent_roll', 'total_units', sum(mix.map((x) => x.count)));
    ck('rent_roll', 'occupied_units', sum(occupied));
    ck('rent_roll', 'gross_potential_rent_monthly', contractual);
    ck('rent_roll', 'gross_potential_rent_annual', contractual * 12);
    const inplace = sum(mix.map((x, i) => occupied[i] * x.avg_rent_inplace));
    ck('rent_roll', 'in_place_rent_monthly', inplace);
    ck('rent_roll', 'in_place_rent_annual', inplace * 12);
    ck('rent_roll', 'net_effective_rent_monthly', inplace - roll.concessions_monthly);
    ck('rent_roll', 'loss_to_lease_monthly', market - contractual);
    ck('rent_roll', 'loss_to_lease_pct', (market - contractual) / market);
    for (const [i, x] of mix.entries()) {
      ck('rent_roll', `unit_mix_summary[${i}].pct_of_total`, x.count / roll.total_units);
      ck(
        'rent_roll',
        `unit_mix_summary[${i}].loss_to_lease_avg`,
        x.avg_rent_market - x.avg_rent_inplace
      );
    }
    for (const [i, x] of (roll.lease_expiration_schedule ?? []).entries())
      ck(
        'rent_roll',
        `lease_expiration_schedule[${i}].pct_of_total_income`,
        x.expiring_rent_monthly / inplace
      );
  }
  if (roll.tenants) {
    const occupied = sum(roll.tenants.map((x) => x.leased_sf ?? 0));
    const total = roll.total_gla ?? roll.total_rentable_sf;
    for (const key of ['occupied_gla', 'occupied_sf']) ck('rent_roll', key, occupied);
    for (const key of ['vacant_gla', 'vacant_sf']) ck('rent_roll', key, total - occupied);
    ck('rent_roll', 'occupancy_pct', occupied / total);
    ck(
      'rent_roll',
      'weighted_avg_rent_psf',
      sum(roll.tenants.map((x) => x.annual_base_rent)) / occupied
    );
    for (const [i, t] of roll.tenants.entries())
      ck('rent_roll', `tenants[${i}].annual_base_rent`, t.leased_sf * t.rent_psf);
  }
  if (roll.tenants && text.includes('inline WALT')) {
    const inline = roll.tenants.filter((t) => t.leased_sf > 0 && !t.anchor_tenant);
    const start = Date.parse(roll.as_of_date);
    const walt =
      sum(
        inline.map((t) => (t.annual_base_rent * (Date.parse(t.lease_expiration) - start)) / 86400000 / 365)
      ) / sum(inline.map((t) => t.annual_base_rent));
    const stated = Number(text.match(/inline WALT ([0-9.]+) years/)?.[1]);
    if (!Number.isFinite(stated) || Math.abs(stated - walt) > 0.005 || !text.includes('weighted by annual base rent, to lease expiration, anchor and vacant space excluded'))
      failures.push(`${name}: inline WALT or weighting disagrees with rent roll`);
  }
  if (roll.segmentation) {
    const revenue = sum(roll.segmentation.map((x) => x.room_nights * x.adr));
    ck('rent_roll', 'occupied_room_nights', sum(roll.segmentation.map((x) => x.room_nights)));
    ck('rent_roll', 'available_room_nights', p.keys * 365);
    ck('rent_roll', 'adr', revenue / roll.occupied_room_nights);
    ck('rent_roll', 'revpar', revenue / roll.available_room_nights);
    ck('rent_roll', 'occupancy', roll.occupied_room_nights / roll.available_room_nights);
    ck('rent_roll', 'vacancy_pct', 1 - roll.occupied_room_nights / roll.available_room_nights);
    ck('noi_model', 'income.rooms_revenue', revenue);
  }
  if (roll.unit_mix && model?.income) {
    if (roll.average_monthly_rate) {
      ck(
        'noi_model',
        'income.gross_potential_revenue',
        roll.total_units * roll.average_monthly_rate * 12
      );
      ck(
        'noi_model',
        'income.vacancy_loss',
        (roll.total_units - roll.occupied_units) * roll.average_monthly_rate * 12
      );
    }
    if (roll.average_monthly_rent_per_bed) {
      ck(
        'noi_model',
        'income.gross_potential_rent',
        roll.total_beds * roll.average_monthly_rent_per_bed * 12
      );
      ck(
        'noi_model',
        'income.vacancy_loss',
        (roll.total_beds - roll.occupied_beds) * roll.average_monthly_rent_per_bed * 12
      );
    }
  }
  if (sections.dc_capacity) {
    const c = sections.dc_capacity;
    ck('valuation', 'commissioned_share', c.critical_it_load_kw / c.planned_it_load_kw);
    ck('valuation', 'utilization', c.contracted_it_load_kw / c.critical_it_load_kw);
    ck('valuation', 'facility_load_kw', c.critical_it_load_kw * c.design_pue);
    ck(
      'valuation',
      'annual_facility_kwh',
      c.contracted_it_load_kw * sections.dc_power.draw_factor * c.measured_pue * 8760
    );
    const revenue = sections.dc_revenue;
    for (const [key, numerator] of [
      ['price_per_commissioned_kw', price],
      ['price_per_kw', price],
      ['noi_per_commissioned_kw', noi],
      ['noi_per_kw', noi],
      ['loan_per_kw', loan],
    ])
      ck('valuation', key, numerator / c.critical_it_load_kw);
    ck(
      'valuation',
      'annual_rent_revenue',
      c.contracted_it_load_kw * revenue.rent_per_kw_month * 12
    );
    ck(
      'valuation',
      'blended_revenue_per_kw_month',
      (val.annual_rent_revenue +
        revenue.interconnection_revenue_annual +
        revenue.services_revenue_annual) /
        c.contracted_it_load_kw /
        12
    );
    ck(
      'valuation',
      'mark_to_market',
      revenue.market_rent_per_kw_month / revenue.rent_per_kw_month - 1
    );
    if (sections.dc_power.billing === 'metered_pass_through') {
      ck('valuation', 'annual_power_cost', 0);
      ck('valuation', 'power_cost_per_kw_month', 0);
    }
    const need = c.planned_it_load_kw * c.design_pue;
    if (c.utility_feed_kw < need && !text.includes('625 kW short'))
      failures.push(
        `${name}: planned utility feed shortfall ${need - c.utility_feed_kw} must be disclosed`
      );
    if (text.includes('2.5 MW phase 2 already pre-leased'))
      failures.push(`${name}: pre-lease prose contradicts contracted minus commissioned load`);
  }
  ck('debt_structure', 'ltc', loan / (su?.total_project_cost ?? su?.total_uses ?? su?.uses?.total));
  ck('valuation', 'ltc', loan / (su?.total_project_cost ?? su?.total_uses ?? su?.uses?.total));
  ck('debt_structure', 'sizing_metrics.ltv', loan / price);
  ck('property', 'parking_ratio_per_1000_sf', (p.parking_spaces / area) * 1000);
  if (roll.tenants) {
    ck('property', 'occupancy_pct', roll.occupancy_pct);
    ck('noi_model', 'income.base_rent', sum(roll.tenants.map((t) => t.annual_base_rent)));
  }
  if (sections.preliminary_sizing) {
    ck('preliminary_sizing', 'proposed_loan', loan);
    ck('preliminary_sizing', 'sizing_basis.carry_noi_annual', noi);
  }
  if (sections.preliminary_sizing?.sizing_basis?.total_cost) {
    const z = sections.preliminary_sizing;
    for (const [i, c] of z.constraints.entries())
      ck('preliminary_sizing', `constraints[${i}].max_loan`, z.sizing_basis.total_cost * c.limit);
    ck(
      'preliminary_sizing',
      'max_supportable_loan',
      Math.min(...z.constraints.map((c) => c.max_loan))
    );
    ck('preliminary_sizing', 'cushion', z.max_supportable_loan - loan);
  }
  if (debt.scheduled_service) {
    const rows = debt.scheduled_service;
    for (const [i, row] of rows.entries())
      ck(
        'debt_structure',
        `scheduled_service[${i}].interest`,
        sum(row.segments.map((x) => x.principal * x.annual_rate))
      );
    ck(
      'debt_structure',
      'annual_debt_service',
      sum(rows.map((x) => x.interest + x.scheduled_principal))
    );
  }
  if (model?.expenses?.operating_ex_reserves !== undefined)
    ck(
      'noi_model',
      'expenses.operating_ex_reserves',
      expenseTotal(model.expenses, 'noi_model.expenses') -
        amount(model.expenses.replacement_reserves)
    );
  if (sections.capital_stack) {
    const c = sections.capital_stack;
    const charge = (t) =>
      t.amortization_months
        ? payment(t.amount, t.rate, t.amortization_months) * 12
        : t.amount * (t.rate ?? 0);
    for (const [i, m] of c.sizing.entries()) {
      const ts = c.tranches.filter(
        (t) => m.over === '*' || t.id === m.over || t.position <= m.through
      );
      const capital = sum(ts.map((t) => t.amount));
      const value =
        m.fn === 'coverage' || m.fn === 'blended_coverage'
          ? noi / sum(ts.map(charge))
          : m.fn === 'debt_yield_through'
            ? noi / capital
            : m.fn === 'ltc_through'
              ? capital / su.uses.total
              : m.fn === 'ltv_through'
                ? capital / val.underwritten_value
                : sum(ts.map((t) => t.amount * (t.rate ?? 0))) /
                  sum(ts.filter((t) => t.rate !== undefined).map((t) => t.amount));
      ck('capital_stack', `sizing[${i}].value`, value);
    }
  }
  for (const key of ['loan_amount', 'senior_loan']) ck('sources_uses', `sources.${key}`, loan);
  ck('sources_uses', 'uses.purchase_price', price);
  if (su?.equity_metrics)
    ck(
      'sources_uses',
      'equity_metrics.equity_total',
      sum(
        Object.entries(su.sources)
          .filter(([k]) => /equity/.test(k))
          .map(([, v]) => amount(v))
      )
    );
  if (sections.mhc_sites)
    for (const key of [
      'total_sites',
      'occupied_sites',
      'park_owned_homes',
      'weighted_pad_rent_monthly',
      'poh_home_rent_monthly',
    ])
      ck('mhc_sites', key, roll[key]);
  if (model?.income) {
    const egi = model.income.effective_gross_income;
    ck('noi_model', 'revenue_per_nrsf', egi / area);
    ck('noi_model', 'revenue_per_bed', egi / p.total_beds);
    ck('noi_model', 'turnover_cost_per_bed', model.expenses.turnover_make_ready / p.total_beds);
    ck('noi_model', 'care_revenue_ratio', model.income.care_revenue / egi);
    ck(
      'noi_model',
      'total_labor_expense',
      sum(['salaries_wages', 'employee_benefits', 'contract_labor'].map((k) => model.expenses[k]))
    );
    ck('noi_model', 'labor_ratio', model.total_labor_expense / egi);
    ck('noi_model', 'revpor_monthly', egi / roll.occupied_units / 12);
    ck('noi_model', 'revpar_per_key', model.income.rooms_revenue / p.keys);
    ck('noi_model', 'gop_margin', model.gross_operating_profit / egi);
    ck(
      'noi_model',
      'gross_operating_profit',
      egi -
        sum(
          [
            'rooms_department',
            'food_beverage_department',
            'other_departmental',
            'administrative_general',
            'sales_marketing',
            'franchise_fees',
            'property_operations_maintenance',
            'utilities',
          ].map((k) => amount(model.expenses[k]))
        )
    );
    ck('noi_model', 'annual_carry_cost', model.expenses.total_operating_expenses);
    ck('noi_model', 'carry_cost_per_acre', model.expenses.total_operating_expenses / p.gross_acres);
  }
  for (const [key, den] of [
    ['price_per_acre', p.gross_acres],
    ['price_per_usable_acre', p.usable_acres],
    ['price_per_buildable_unit', p.entitled_units],
    ['noi_per_site', p.total_sites],
    ['loan_per_site', p.total_sites],
  ])
    ck(
      'valuation',
      key,
      (key.startsWith('noi') ? noi : key.startsWith('loan') ? loan : price) / den
    );
  ck('valuation', 'projected_gross_sellout', val.projected_lot_price * p.entitled_units);
  if (roll.unit_mix) {
    const mix = roll.unit_mix;
    const occupied = sum(mix.map((x) => x.occupied_units ?? x.occupied_beds));
    const count = sum(mix.map((x) => x.units));
    ck(
      'rent_roll',
      'average_monthly_rate',
      sum(mix.map((x) => x.units * x.average_monthly_rate)) / count
    );
    ck(
      'rent_roll',
      'average_monthly_rent_per_bed',
      sum(mix.map((x) => x.beds * x.rent_per_bed)) / roll.total_beds
    );
    ck('rent_roll', 'total_units', count);
    ck('rent_roll', 'rentable_units', count);
    ck('rent_roll', 'occupied_units', occupied);
    ck('rent_roll', 'occupied_beds', occupied);
    ck('rent_roll', 'total_beds', sum(mix.map((x) => x.beds)));
    ck('rent_roll', 'physical_occupancy', occupied / count);
    ck('rent_roll', 'occupancy', occupied / (roll.total_beds ?? count));
    ck('rent_roll', 'vacancy_pct', 1 - occupied / (roll.total_beds ?? count));
    ck('rent_roll', 'pre_lease_rate', roll.preleased_beds / roll.total_beds);
    ck('property', 'beds_per_unit_avg', p.total_beds / p.total_units);
    ck('property', 'net_rentable_square_feet', sum(mix.map((x) => x.nrsf)));
    if (roll.average_monthly_rent_per_bed)
      ck(
        'noi_model',
        'income.vacancy_credit_loss',
        (roll.total_beds - roll.occupied_beds) * roll.average_monthly_rent_per_bed * 12
      );
  }
  if (roll.site_mix_summary) {
    ck('rent_roll', 'total_sites', sum(roll.site_mix_summary.map((x) => x.count)));
    ck('rent_roll', 'vacant_sites', roll.total_sites - roll.occupied_sites);
    ck('rent_roll', 'physical_occupancy_pct', roll.occupied_sites / roll.total_sites);
    ck('noi_model', 'income.pad_rent', roll.occupied_sites * roll.weighted_pad_rent_monthly * 12);
    ck(
      'noi_model',
      'income.poh_home_rent',
      roll.park_owned_homes * roll.poh_home_rent_monthly * 12
    );
    ck(
      'valuation',
      'annual_pad_rent_potential',
      roll.total_sites * roll.weighted_pad_rent_monthly * 12
    );
    ck(
      'valuation',
      'annual_poh_home_rent_potential',
      roll.park_owned_homes * roll.poh_home_rent_monthly * 12
    );
    ck('valuation', 'poh_share', roll.park_owned_homes / roll.total_sites);
    ck('valuation', 'physical_occupancy', roll.occupied_sites / roll.total_sites);
  }
  if (sections.components) {
    const components = Object.entries(sections.components).filter(([k]) => !k.startsWith('_'));
    for (const [key, c] of components)
      ck(
        'components',
        `${key}.net_operating_income`,
        c.effective_gross_income - c.operating_expenses
      );
    ck('noi_model', 'net_operating_income', sum(components.map(([, c]) => c.net_operating_income)));
    if (Math.abs(sum(components.map(([, c]) => c.allocation_pct)) - 1) > 1e-12)
      failures.push(`${name}: component price allocations do not sum to one`);
  }
  ck('market_analysis', 'cap_rates.subject_going_in', noi / price);
  if (Array.isArray(sections.validation?.financial_validity)) {
    for (const [i, flag] of sections.validation.financial_validity.entries()) {
      if (flag.metric === 'dscr') {
        ck(
          'validation',
          `financial_validity[${i}].value`,
          debt.sizing_metrics?.dscr_noi?.[0]?.value
        );
        if (flag.band === 'warning' && flag.value >= flag.threshold?.min)
          failures.push(`${name}: obsolete DSCR warning`);
      }
    }
  }
  if (sections.market_observations) {
    const observations = sections.market_observations.observations;
    const goingIn = observations.findIndex((x) => x.field_path === 'valuation.going_in_cap_rate');
    const exit = observations.findIndex((x) => x.field_path === 'valuation.exit_cap_rate_pct');
    if (goingIn >= 0 && exit >= 0) {
      const spread = Number(observations[exit].basis.match(/plus ([0-9]+)bps/)?.[1]) / 10000;
      ck(
        'market_observations',
        `observations[${exit}].value`,
        observations[goingIn].value + spread
      );
      for (const key of ['low', 'central', 'high'])
        ck(
          'market_observations',
          `observations[${exit}].range.${key}`,
          observations[goingIn].range[key] + spread
        );
    }
  }
  if (sections.dcf?.annual_cash_flows) parkview();
  function parkview() {
    const d = sections.dcf;
    const a = d.assumptions;
    const years = d.annual_cash_flows;
    const exit = d.exit_analysis;
    const ret = d.returns;
    const eq = su.equity_metrics.equity_total;
    const initial = years[0];
    ck('noi_model', 'vs_t12_noi', sections.operating_statement.net_operating_income);
    ck(
      'noi_model',
      'vs_t12_variance_pct',
      noi / sections.operating_statement.net_operating_income - 1
    );
    for (const [i, y] of years.entries()) {
      for (const [key, growth] of [
        ['effective_gross_income', a.revenue_growth_rate],
        ['total_expenses', a.expense_growth_rate],
        ['gross_potential_rent', a.revenue_growth_rate],
      ])
        if (i) ck('dcf', `annual_cash_flows[${i}].${key}`, years[i - 1][key] * (1 + growth));
      ck(
        'dcf',
        `annual_cash_flows[${i}].net_operating_income`,
        y.effective_gross_income - y.total_expenses
      );
      ck(
        'dcf',
        `annual_cash_flows[${i}].net_cash_flow_levered`,
        y.net_operating_income - y.annual_debt_service
      );
      ck('dcf', `annual_cash_flows[${i}].net_cash_flow_unlevered`, y.net_operating_income);
      ck('dcf', `annual_cash_flows[${i}].cash_on_cash_return`, y.net_cash_flow_levered / eq);
      ck(
        'dcf',
        `annual_cash_flows[${i}].annual_debt_service`,
        i ? payment(loan, rate, months) * 12 : loan * rate
      );
      ck(
        'dcf',
        `annual_cash_flows[${i}].loan_balance_eoy`,
        balance(loan, rate, months, Math.max(0, (i + 1) * 12 - io))
      );
    }
    const forward =
      initial.effective_gross_income * (1 + a.revenue_growth_rate) ** d.hold_period_years -
      initial.total_expenses * (1 + a.expense_growth_rate) ** d.hold_period_years;
    ck('dcf', 'exit_analysis.exit_noi', forward);
    ck(
      'dcf',
      'exit_analysis.exit_value_gross',
      exit.exit_noi / (exit.exit_cap_rate ?? exit.cap_rate)
    );
    ck('dcf', 'exit_analysis.exit_cap_rate', a.exit_cap_rate);
    ck('dcf', 'exit_analysis.disposition_costs', exit.exit_value_gross * a.disposition_costs_pct);
    ck('dcf', 'exit_analysis.exit_value_net', exit.exit_value_gross - exit.disposition_costs);
    ck('dcf', 'exit_analysis.loan_balance_at_exit', years.at(-1).loan_balance_eoy);
    ck(
      'dcf',
      'exit_analysis.net_proceeds_to_equity',
      exit.exit_value_net - exit.loan_balance_at_exit
    );
    ck('dcf', 'exit_analysis.exit_value_per_unit', exit.exit_value_gross / units);
    ck('dcf', 'exit_analysis.exit_value_per_sqft', exit.exit_value_gross / area);
    const stream = [-eq, ...years.map((y) => y.net_cash_flow_levered)];
    stream[stream.length - 1] += exit.net_proceeds_to_equity;
    const unleveredOutlay = su.total_project_cost - su.uses.closing_costs.loan_origination_fee;
    ck('dcf', 'returns.unlevered_initial_outlay', unleveredOutlay, 0);
    const money = (value) => `$${value.toLocaleString('en-US')}`;
    if (!d._notes.includes(`Unlevered initial outlay is ${money(unleveredOutlay)}, excluding the ${money(su.uses.closing_costs.loan_origination_fee)} loan origination fee`))
      failures.push(`${name}: unlevered outlay narrative includes financing costs or disagrees with uses`);
    used.add('dcf._notes@text[0]');
    used.add('dcf._notes@text[1]');
    const unlevered = [-unleveredOutlay, ...years.map((y) => y.net_cash_flow_unlevered)];
    unlevered[unlevered.length - 1] += exit.exit_value_net;
    ck('dcf', 'returns.levered_irr', irr(stream));
    ck('dcf', 'returns.unlevered_irr', irr(unlevered));
    ck('dcf', 'returns.equity_multiple', sum(stream.slice(1)) / eq);
    ck('dcf', 'returns.total_equity_distributions', sum(stream.slice(1)));
    ck('dcf', 'returns.npv', npv(stream, ret.discount_rate_used));
    ck(
      'dcf',
      'returns.avg_cash_on_cash',
      sum(years.map((y) => y.net_cash_flow_levered / eq)) / years.length
    );
    ck(
      'debt_structure',
      'balloon_payment_est',
      balance(loan, rate, months, d.hold_period_years * 12 - io)
    );
    ck(
      'debt_structure',
      'sizing_metrics.inplace.dscr_noi[0].value',
      sections.operating_statement.net_operating_income / debt.amortizing_sizing_annual_debt_service
    );
    ck(
      'debt_structure',
      'sizing_metrics.inplace.debt_yield_noi[0].value',
      sections.operating_statement.net_operating_income / loan
    );
    ck(
      'noi_model',
      'projections.year_1.projected_egi',
      initial.effective_gross_income * (1 + a.revenue_growth_rate)
    );
    ck(
      'noi_model',
      'projections.year_1.projected_opex',
      initial.total_expenses * (1 + a.expense_growth_rate)
    );
    ck('noi_model', 'projections.year_1.projected_noi', years[1].net_operating_income);
    ck('noi_model', 'projections.year_2.projected_noi', years[2].net_operating_income);
    ck('stress_tests', 'base_noi', noi);
    ck('stress_tests', 'base_dscr', noi / debt.amortizing_sizing_annual_debt_service);
    ck('stress_tests', 'base_debt_yield', noi / loan);
    const max = sections.preliminary_sizing?.constraints;
    if (max) {
      for (const [key, test] of [
        ['max_loan_at_ltv', 'max_ltv'],
        ['max_loan_at_dscr', 'min_dscr'],
        ['max_loan_at_debt_yield', 'min_debt_yield'],
      ])
        ck('debt_structure', `sizing_metrics.${key}`, max.find((x) => x.test === test).max_loan);
      ck(
        'debt_structure',
        'sizing_metrics.headroom_ltv_bps',
        (max[0].limit - loan / price) * 10000
      );
      ck(
        'debt_structure',
        'sizing_metrics.headroom_dscr',
        noi / debt.amortizing_sizing_annual_debt_service - max[1].limit
      );
      ck(
        'debt_structure',
        'sizing_metrics.headroom_debt_yield_bps',
        (noi / loan - max[2].limit) * 10000
      );
    }
    for (const [i, calculation] of (sections.custom_calculations?.calculations ?? []).entries()) {
      const inputs = Object.fromEntries(
        calculation.inputs.map((x) => [
          x.variable,
          x.is_live_ref ? get(sections, x.source_ref) : x.value,
        ])
      );
      const value =
        calculation.calc_id === 'cc_001'
          ? inputs.noi / (inputs.purchase_price + inputs.closing_costs + inputs.reserves)
          : inputs.annual_ds / inputs.loan_amount;
      ck('custom_calculations', `calculations[${i}].result`, value);
    }
    if (
      !d._notes?.includes('all EGI, including other income') ||
      !d._notes.includes('Debt service, balances, initial equity and sale-cost rate stay fixed')
    )
      failures.push(`${name}: sensitivity growth and fixed-line convention is missing`);
    const grid = d.sensitivity_matrix;
    const sensitivity = (growth, cap) => {
      const flows = years.map(
        (y, i) =>
          initial.effective_gross_income * (1 + growth) ** i -
          initial.total_expenses * (1 + a.expense_growth_rate) ** i -
          y.annual_debt_service
      );
      const next =
        initial.effective_gross_income * (1 + growth) ** years.length -
        initial.total_expenses * (1 + a.expense_growth_rate) ** years.length;
      flows[flows.length - 1] +=
        (next / cap) * (1 - a.disposition_costs_pct) - exit.loan_balance_at_exit;
      return irr([-eq, ...flows]);
    };
    for (const [i, cap] of grid.exit_cap_rate_axis.entries())
      for (const [j, g] of grid.rent_growth_axis.entries())
        ck('dcf', `sensitivity_matrix.irr_grid[${i}][${j}]`, sensitivity(g, cap));
    const custom = sections.custom_scenarios;
    for (const [i, sweep] of (custom?.sensitivity_sweeps ?? []).entries())
      for (const [j, cap] of sweep.variable_values.entries())
        ck(
          'custom_scenarios',
          `sensitivity_sweeps[${i}].results[${j}]`,
          sensitivity(a.revenue_growth_rate, cap)
        );
    const scenario = custom?.scenarios?.[0];
    if (scenario) {
      for (const [key, value] of Object.entries({
        noi,
        egi: initial.effective_gross_income,
        ltv: loan / price,
        debt_yield: noi / loan,
        cash_on_cash_yr1: years[0].net_cash_flow_levered / eq,
      }))
        ck('custom_scenarios', `scenarios[0].results.${key}`, value);
      const cf = years.map(
        (y, i) => y.net_operating_income - (i < 2 ? loan * rate : y.annual_debt_service)
      );
      const remaining = balance(loan, rate, months, years.length * 12 - 24);
      cf[cf.length - 1] += exit.exit_value_net - remaining;
      ck('custom_scenarios', 'scenarios[0].results.irr', irr([-eq, ...cf]));
      ck('custom_scenarios', 'scenarios[0].results.equity_multiple', sum(cf) / eq);
      ck(
        'custom_scenarios',
        'scenarios[0].results.additional_metrics.yr2_cash_flow_with_24mo_io',
        years[1].net_operating_income - loan * rate
      );
      ck(
        'custom_scenarios',
        'scenarios[0].results.additional_metrics.yr2_coc_with_24mo_io',
        (years[1].net_operating_income - loan * rate) / eq
      );
      ck(
        'custom_scenarios',
        'scenarios[0].results.additional_metrics.yr2_dscr_io',
        years[1].net_operating_income / (loan * rate)
      );
      ck(
        'custom_scenarios',
        'scenarios[0].results.additional_metrics.yr3_dscr_amortizing',
        years[2].net_operating_income / years[2].annual_debt_service
      );
    }
    for (const [i, s] of (sections.stress_tests?.scenarios ?? []).entries()) {
      const prefix = `scenarios[${i}]`;
      ck(
        'stress_tests',
        `${prefix}.resulting_egi`,
        initial.effective_gross_income * (1 + s.revenue_shock_pct)
      );
      ck(
        'stress_tests',
        `${prefix}.resulting_opex`,
        initial.total_expenses * (1 + s.expense_shock_pct)
      );
      ck('stress_tests', `${prefix}.resulting_noi`, s.resulting_egi - s.resulting_opex);
      ck(
        'stress_tests',
        `${prefix}.resulting_debt_service`,
        debt.amortizing_sizing_annual_debt_service
      );
      ck('stress_tests', `${prefix}.resulting_dscr`, s.resulting_noi / s.resulting_debt_service);
      ck('stress_tests', `${prefix}.resulting_debt_yield`, s.resulting_noi / loan);
      if (s.passes_dscr_minimum !== s.resulting_dscr >= s.minimum_dscr_threshold)
        failures.push(`${name}: ${prefix} DSCR decision`);
      if (s.passes_debt_yield_minimum !== s.resulting_debt_yield >= s.minimum_debt_yield_threshold)
        failures.push(`${name}: ${prefix} yield decision`);
    }
    const calc = sections.custom_calculations?.calculations?.find((x) => x.calc_id === 'cc_002');
    if (calc) {
      const input = calc.inputs.find((x) => x.variable === 'annual_ds');
      const resolved = get(sections, input.source_ref);
      check('custom_calculations.calculations[1].result', calc.result, resolved / loan);
      if (input.source_ref !== 'debt_structure.amortizing_sizing_annual_debt_service')
        failures.push(`${name}: loan constant must read amortizing service`);
    }
    if (name.includes('reviewed')) {
      for (const phrase of [
        'financial data is entirely absent',
        'financial profile is entirely absent',
        'Stress test data is entirely absent',
        'Stress test results are entirely null',
        'Equity multiple is not specified',
        '5–8% NOI decline',
      ])
        if (text.includes(phrase)) failures.push(`${name}: contradictory narrative: ${phrase}`);
    }
  }
  const risk = sections.risk_assessment;
  if (risk?.weighted_risk_score_components) {
    for (const key of Object.keys(risk.weighted_risk_score_components)) {
      const dimension = risk.dimension_scores[key];
      ck('risk_assessment', `weighted_risk_score_components.${key}.raw`, dimension.score, 0);
      ck('risk_assessment', `weighted_risk_score_components.${key}.weighted`, dimension.score * dimension.weight);
    }
    ck('risk_assessment', 'risk_score', sum(Object.values(risk.weighted_risk_score_components).map((x) => x.weighted)), 0);
    ck('risk_assessment', 'pipeline_gate_status.conditions_outstanding', risk.conditions_for_approval.length, 0);
  }
  // Frontmatter quick metrics are redundant claims, checked against local sections.
  const front = text.match(/^---\n(.*?)\n---/s)?.[1] ?? '';
  const quick = {
    noi_underwritten: noi,
    loan_amount: loan,
    ltv: loan / (debt.ltv_basis === 'underwritten-value' ? val.underwritten_value : price),
    cap_rate: noi / price,
    going_in_cap_rate: noi / price,
    debt_yield_noi: noi / loan,
    dscr_noi:
      noi /
      (debt.amortizing_sizing_annual_debt_service ??
        (months && io === 0 && rate && !debt.scheduled_service
          ? payment(loan, rate, months) * 12
          : ds)),
    irr_projected: sections.dcf?.returns?.levered_irr,
  };
  for (const [key, value] of Object.entries(quick)) {
    const m = front.match(new RegExp(`^  ${key}: +(-?[0-9.]+)`, 'm'));
    if (!m || !Number.isFinite(value)) continue;
    used.add(`@frontmatter.${key}`);
    const actual = Number(m[1]);
    const q = 10 ** -(m[1].split('.')[1]?.length ?? 0);
    if (name.endsWith('verification/deal.wrong-cap-rate.uwx.md') && key === 'cap_rate') {
      assert.equal(actual, 0.06);
      assert.ok(Math.abs(actual - value) > q);
      continue;
    }
    if (Math.abs(actual - value) > q + 1e-12)
      failures.push(`${name}: quick_metrics.${key}: ${actual} != ${value}`);
  }
  // Numeric claims in prose/notes are also inventoried. Recognized formula
  // bindings are tested above; unbound prose needs an explicit missing input.
  const narrative = text.replace(/```json[^\n]*\n.*?\n```/gs, '').replace(/^---\n.*?\n---/s, '');
  for (const [i, m] of [
    ...narrative.matchAll(
      /(?:\$[0-9][0-9,.]*(?:\s*(?:million|billion))?|[−-]?[0-9]+(?:\.[0-9]+)?(?:%|x\b|\s*bps?\b))/g
    ),
  ].entries())
    numeric.set(`@prose[${i}]`, m[0]);
  for (const b of bs) {
    const visit = (v, path) => {
      if (typeof v === 'string')
        for (const [i, m] of [
          ...v.matchAll(
            /(?:\$[0-9][0-9,.]*(?:\s*(?:million|billion))?|[−-]?[0-9]+(?:\.[0-9]+)?(?:%|x\b|\s*bps?\b))/g
          ),
        ].entries())
          numeric.set(`${b.id}.${path}@text[${i}]`, m[0]);
      else if (v && typeof v === 'object')
        for (const [k, x] of Object.entries(v))
          if (k !== '_meta')
            visit(x, Array.isArray(v) ? `${path}[${k}]` : path ? `${path}.${k}` : k);
    };
    visit(b.data, '');
  }
  if (lite.size) {
    const eq = lite.get('debt.loan_amount');
    const cost = lite.get('acquisition.purchase_price');
    const income = lite.get('noi.net_operating_income');
    if (eq && cost && income) {
      const values = {
        DSCR: income / lite.get('debt.annual_debt_service'),
        LTV: eq / cost,
        'cap rate': income / cost,
        'debt yield': income / eq,
      };
      for (const [label, value] of Object.entries(values)) {
        const m = text.match(new RegExp(`${label} ([0-9]+\\.[0-9]+)`));
        if (m && Math.abs(Number(m[1]) - value) > 10 ** -m[1].split('.')[1].length)
          failures.push(`${name}: Lite prose ${label} disagrees with anchored inputs`);
      }
    }
  }
  coverage[name] = used.size;
  unresolved[name] = Object.fromEntries([...numeric].filter(([k]) => !used.has(k)));
}
for (const [name, text] of documents) audit(name, text);

test('all example documents, fragments and ZIP members satisfy independent arithmetic', (_t) => {
  assert.ok(documents.length >= 60, `document inventory shrank: ${documents.length}`);
  assert.deepEqual(failures, []);
});
// A single explicit inventory of figures without an executable relation. Entries
// name the missing source/model; new or changed entries require deliberate review.
const inventoryPath = new URL('./example-figures-unchecked.json', import.meta.url);
function assertInventory(actual) {
  const inventory = JSON.parse(readFileSync(inventoryPath, 'utf8'));
  assert.deepEqual(
    inventory.documents,
    Object.keys(actual).sort(),
    'new or removed example document'
  );
  const entries = new Map();
  for (const entry of inventory.figures) {
    assert.ok(entry.missing_input.trim(), `missing reason for ${entry.figure}`);
    for (const file of entry.files) {
      const key = `${file}#${entry.figure}`;
      assert.ok(!entries.has(key), `duplicate unchecked entry: ${key}`);
      entries.set(key, entry);
    }
  }
  for (const [file, figures] of Object.entries(actual))
    for (const [path, value] of Object.entries(figures)) {
      const key = `${file}#${path}`;
      const entry = entries.get(key);
      assert.ok(
        entry,
        `${file}: ${path} (${value}): new unchecked figure; supply a relation or name its missing input`
      );
      assert.equal(entry.value, value, `${file}: ${path}: unchecked figure changed`);
      entries.delete(key);
    }
  assert.equal(entries.size, 0, `stale unchecked entries: ${[...entries.keys()].join(', ')}`);
}
test('no new unchecked figure is silently admitted', () => assertInventory(unresolved));

// These vectors intentionally freeze a different corpus, rather than claiming
// to be current corrected examples. Do not regenerate them with example copies.
const frozenVectors = [
  {
    file: 'conformance/rfc-0089/fixtures/complete-current.uwx.md',
    sha256: '15b7e85dc2fd96d6ab7658a3b79b94757af89cfe09bd56a788b4ed6b5ef5d167',
  },
];
test('the named RFC 0089 frozen vector stays byte-identical', () => {
  for (const vector of frozenVectors)
    assert.equal(
      createHash('sha256')
        .update(readFileSync(join(root, vector.file)))
        .digest('hex'),
      vector.sha256
    );
});

test('the deliberately wrong cap-rate example stays wrong, and only at its named quote', () => {
  const valid = readFileSync(join(root, 'examples/verification/deal.uwx.md'), 'utf8');
  const wrong = readFileSync(
    join(root, 'examples/verification/deal.wrong-cap-rate.uwx.md'),
    'utf8'
  );
  assert.equal(
    wrong.replace(/^currency_code: USD\n/m, ''),
    valid.replace(/^currency_code: USD\n/m, '').replace(/^( {2}cap_rate: +)0\.0542$/m, '$10.0600')
  );
});

test('mutations to each arithmetic family are rejected', () => {
  const [name, source] = documents.find(
    ([file]) => file === 'examples/Parkview-Apts-Glendale-AZ.uwx.md'
  );
  const mutations = [
    ['T-12 footing', '"real_estate_taxes": 36600', '"real_estate_taxes": 37600'],
    ['rent detail', '"in_place_rent_monthly": 51275', '"in_place_rent_monthly": 52275'],
    ['per-area figure', '"noi_per_sqft": 9.95', '"noi_per_sqft": 10.95'],
    ['mortgage', '"annual_debt_service": 296100', '"annual_debt_service": 297100'],
    ['growth', '"effective_gross_income": 649864', '"effective_gross_income": 659864'],
    ['forward income', '"exit_noi": 466337.67165406', '"exit_noi": 476337.67165406'],
    ['sale', '"exit_value_gross": 7772294.53', '"exit_value_gross": 7872294.53'],
    ['balance', '"loan_balance_at_exit": 4762722', '"loan_balance_at_exit": 4862722'],
    ['levered IRR', '"levered_irr": 0.0657', '"levered_irr": 0.1657'],
    ['unlevered IRR', '"unlevered_irr": 0.0625', '"unlevered_irr": 0.1625'],
    ['unlevered outlay', '"unlevered_initial_outlay": 7389600', '"unlevered_initial_outlay": 7440000'],
    ['unlevered outlay note', 'Unlevered initial outlay is $7,389,600', 'Unlevered initial outlay is $7,440,000'],
    ['multiple', '"equity_multiple": 1.35', '"equity_multiple": 2.35'],
    ['NPV', '"npv": -44927.78', '"npv": 44927.78'],
    ['sensitivity', '0.0687,', '0.1687,'],
    ['scenario', '"yr2_cash_flow_with_24mo_io": 113605', '"yr2_cash_flow_with_24mo_io": 123605'],
    [
      'live formula reference',
      '"source_ref": "debt_structure.amortizing_sizing_annual_debt_service"',
      '"source_ref": "debt_structure.annual_debt_service"',
    ],
  ];
  for (const [label, find, replacement] of mutations) {
    assert.ok(source.includes(find), `${label} mutation no longer targets a figure`);
    const count = failures.length;
    const originalCoverage = coverage[name];
    const originalUnresolved = unresolved[name];
    audit(name, source.replace(find, replacement));
    assert.ok(failures.length > count, `${label} mutation escaped arithmetic checking`);
    failures.splice(count);
    coverage[name] = originalCoverage;
    unresolved[name] = originalUnresolved;
  }
});

test('new numerical fields and new narrative figures fail the unchecked inventory', () => {
  const clone = structuredClone(unresolved);
  const file = Object.keys(clone)[0];
  clone[file]['noi_model.new_claim'] = '123456';
  assert.throws(() => assertInventory(clone), /new unchecked figure/);
  delete clone[file]['noi_model.new_claim'];
  clone[file]['@prose[9999]'] = '$123,456';
  assert.throws(() => assertInventory(clone), /new unchecked figure/);
});

test('rent weighting, risk footing and approval-condition count reject drift', () => {
  for (const [name, find, replacement] of [
    ['examples/Cactus-Crossing-Retail-Mesa-AZ.uwx.md', 'inline WALT 4.73 years', 'inline WALT 4.70 years'],
    ['examples/Cactus-Crossing-Retail-Mesa-AZ.uwx.md', 'weighted by annual base rent', 'weighted by leased area'],
    ['examples/parkview-reviewed.uwx.md', '"risk_score": 63.15', '"risk_score": 62'],
    ['examples/parkview-reviewed.uwx.md', '"conditions_outstanding": 9', '"conditions_outstanding": 7'],
    ['examples/parkview-reviewed.uwx.md', '"weighted": 14.5', '"weighted": 15.5'],
  ]) {
    const source = documents.find(([file]) => file === name)[1];
    assert.ok(source.includes(find));
    const count = failures.length;
    const originalCoverage = coverage[name];
    const originalUnresolved = unresolved[name];
    audit(name, source.replace(find, replacement));
    assert.ok(failures.length > count, `relation mutation escaped: ${find}`);
    failures.splice(count);
    coverage[name] = originalCoverage;
    unresolved[name] = originalUnresolved;
  }
});

test('arithmetic audit inventory size', (t) => {
  t.diagnostic(
    `${documents.length} documents; ${sum(Object.values(coverage))} independently compared fields; ${sum(Object.values(unresolved).map((x) => Object.keys(x).length))} named source or unchecked figures`
  );
});

test('all three document-fact Lite views transcribe their supplied JSON', () => {
  for (const stem of ['offering-memorandum', 'appraisal-abstract', 'loan-quote']) {
    const file = join(root, 'examples/document-facts', stem);
    const expected = JSON.parse(readFileSync(`${file}.json`, 'utf8'));
    const extended = { ...blocks(readFileSync(`${file}.uwx.md`, 'utf8'))[0].data };
    delete extended._meta;
    assert.deepEqual(extended, expected);
    assert.deepEqual(blocks(readFileSync(`${file}.view.uw.md`, 'utf8'))[0].data, expected);
  }
});

test('the Parkview Lite twin carries the corrected local record inputs and T-12 NOI', () => {
  const extended = Object.fromEntries(
    blocks(readFileSync(join(root, 'examples/Parkview-Apts-Glendale-AZ.uwx.md'), 'utf8')).map(
      (b) => [b.id, b.data]
    )
  );
  const lite = readFileSync(join(root, 'examples/Parkview-Apts-Glendale-AZ.uw.md'), 'utf8');
  const expected = {
    'property.total_units': extended.property.total_units,
    'property.total_nra_sqft': extended.property.total_nra_sqft,
    'acquisition.purchase_price': extended.valuation.purchase_price,
    'valuation.going_in_cap_rate': extended.dcf.assumptions.going_in_cap_rate,
    'noi.net_operating_income': extended.noi_model.net_operating_income,
    'debt.loan_amount': extended.debt_structure.loan_amount,
    'debt.interest_rate': extended.debt_structure.interest_rate,
    'debt.annual_debt_service': extended.debt_structure.annual_debt_service,
  };
  const actual = {};
  for (const m of lite.matchAll(/^[-*] .*?: ([^<\n]+)<!-- uw:([a-z_.]+)[^>]*-->/gm)) {
    actual[m[2]] =
      Number(m[1].trim().replaceAll(',', '').replace(/[$%]/g, '')) *
      (m[1].includes('%') ? 0.01 : 1);
  }
  for (const [path, value] of Object.entries(expected))
    assert.ok(Math.abs(actual[path] - value) < 1e-12, path);
  const statedT12 = Number(
    lite.match(/Trailing-twelve actual NOI was\n\$([0-9,]+)/)?.[1].replaceAll(',', '')
  );
  assert.equal(statedT12, extended.operating_statement.net_operating_income);
});
