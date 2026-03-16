/* ============================================================
   AUSTRALIAN CGT CALCULATOR — script.js
   2025–26 Financial Year
   Tester: DarnOsint | https://github.com/DarnOsint
   ============================================================ */

'use strict';

/* ──────────────────────────────────────────────────────────────
   1. TAX RATE TABLES — 2025–26 ATO Resident Marginal Rates
   ────────────────────────────────────────────────────────────── */
const TAX_BRACKETS = [
  { min: 0,       max: 18200,   base: 0,      rate: 0.00  },
  { min: 18201,   max: 45000,   base: 0,      rate: 0.19  },
  { min: 45001,   max: 135000,  base: 5092,   rate: 0.325 },
  { min: 135001,  max: 190000,  base: 34342,  rate: 0.37  },
  { min: 190001,  max: Infinity,base: 54682,  rate: 0.45  },
];

const MEDICARE_LEVY_RATE = 0.02;

/* ──────────────────────────────────────────────────────────────
   2. UTILITY FUNCTIONS
   ────────────────────────────────────────────────────────────── */

/**
 * Format a number as Australian currency string.
 * @param {number} n
 * @param {boolean} [showSign=false]
 * @returns {string}
 */
function fmtCurrency(n, showSign = false) {
  if (!isFinite(n)) return '$0.00';
  const abs = Math.abs(n);
  const formatted = abs.toLocaleString('en-AU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (showSign && n < 0) return `−$${formatted}`;
  if (showSign && n > 0) return `+$${formatted}`;
  return `$${formatted}`;
}

/**
 * Format a percentage with up to 2 decimal places.
 */
function fmtPct(n) {
  if (!isFinite(n) || n === 0) return '0%';
  return `${(n * 100).toFixed(2)}%`;
}

/**
 * Get a numeric value from an input field (default 0).
 */
function getNum(id) {
  const val = parseFloat(document.getElementById(id).value);
  return isNaN(val) || val < 0 ? 0 : val;
}

/**
 * Get a Date object from a date input (or null).
 */
function getDate(id) {
  const val = document.getElementById(id).value;
  if (!val) return null;
  return new Date(val + 'T00:00:00');
}

/**
 * Days between two Date objects (absolute value).
 */
function daysBetween(a, b) {
  return Math.abs((b - a) / (1000 * 60 * 60 * 24));
}

/* ──────────────────────────────────────────────────────────────
   3. TAX CALCULATION ENGINE
   ────────────────────────────────────────────────────────────── */

/**
 * Calculate income tax (before Medicare) on a given taxable income.
 * Uses 2025–26 ATO marginal rates.
 * @param {number} income — taxable income in dollars
 * @returns {number} income tax payable
 */
function calcIncomeTax(income) {
  if (income <= 0) return 0;
  for (const bracket of TAX_BRACKETS) {
    if (income <= bracket.max) {
      return bracket.base + Math.max(0, income - bracket.min + 1) * bracket.rate;
    }
  }
  return 0;
}

/**
 * Full marginal tax breakdown: returns tax payable and effective rate.
 * Includes Medicare Levy.
 * @param {number} income
 * @returns {{ incomeTax: number, medicare: number, total: number, effectiveRate: number }}
 */
function calcTax(income) {
  if (income <= 0) return { incomeTax: 0, medicare: 0, total: 0, effectiveRate: 0 };
  const incomeTax = calcIncomeTax(income);
  const medicare  = income * MEDICARE_LEVY_RATE;
  const total     = incomeTax + medicare;
  const effectiveRate = income > 0 ? total / income : 0;
  return { incomeTax, medicare, total, effectiveRate };
}

/**
 * Calculate the marginal bracket tax for a slice of income from `base` to `base + gain`.
 * This isolates the tax attributable specifically to the capital gain component.
 */
function calcTaxOnSlice(baseIncome, sliceAmount) {
  if (sliceAmount <= 0) return { incomeTax: 0, medicare: 0, total: 0, effectiveRate: 0 };
  const taxOnBase  = calcIncomeTax(baseIncome);
  const taxOnTotal = calcIncomeTax(baseIncome + sliceAmount);
  const incomeTax  = taxOnTotal - taxOnBase;
  const medicare   = sliceAmount * MEDICARE_LEVY_RATE;
  const total      = incomeTax + medicare;
  const effectiveRate = sliceAmount > 0 ? total / sliceAmount : 0;
  return { incomeTax, medicare, total, effectiveRate };
}

/**
 * Per-bracket breakdown of how the capital gain component is taxed.
 * Returns array of { label, rate, amount, taxPaid }
 */
function breakdownByBracket(baseIncome, netCapGain) {
  const rows = [];
  const BRACKETS_DISPLAY = [
    { label: '$0 – $18,200',       min: 0,      max: 18200,  rate: 0.00  },
    { label: '$18,201 – $45,000',  min: 18200,  max: 45000,  rate: 0.19  },
    { label: '$45,001 – $135,000', min: 45000,  max: 135000, rate: 0.325 },
    { label: '$135,001 – $190,000',min: 135000, max: 190000, rate: 0.37  },
    { label: '$190,001+',          min: 190000, max: Infinity,rate: 0.45  },
  ];

  let remaining = netCapGain;
  let incomeCursor = baseIncome;

  for (const bracket of BRACKETS_DISPLAY) {
    if (remaining <= 0) break;

    // How much of baseIncome sits below this bracket?
    const startInThisBracket = Math.max(0, incomeCursor - bracket.min);
    const bracketCapacity    = bracket.max - Math.max(incomeCursor, bracket.min);

    if (bracketCapacity <= 0) {
      incomeCursor = Math.max(incomeCursor, bracket.max);
      continue;
    }

    const amountInBracket = Math.min(remaining, bracketCapacity);
    rows.push({
      label:   bracket.label,
      rate:    bracket.rate,
      amount:  amountInBracket,
      taxPaid: amountInBracket * bracket.rate,
    });
    remaining    -= amountInBracket;
    incomeCursor  = bracket.min + startInThisBracket + amountInBracket;
  }

  return rows;
}

/* ──────────────────────────────────────────────────────────────
   4. MAIN CALCULATE FUNCTION
   ────────────────────────────────────────────────────────────── */

function calculate() {
  /* — Read inputs — */
  const assetType          = document.querySelector('input[name="assetType"]:checked').value;
  const isResident         = document.getElementById('isResident').checked;
  const isMainResidence    = document.getElementById('isMainResidence').checked;

  const purchasePrice      = getNum('purchasePrice');
  const stampDuty          = getNum('stampDuty');
  const purchaseLegal      = getNum('purchaseLegal');
  const purchaseOther      = getNum('purchaseOther');
  const capitalImprovements= getNum('capitalImprovements');
  const purchaseDate       = getDate('purchaseDate');

  const salePrice          = getNum('salePrice');
  const agentCommission    = getNum('agentCommission');
  const saleLegal          = getNum('saleLegal');
  const saleOther          = getNum('saleOther');
  const saleDate           = getDate('saleDate');

  const otherIncome        = getNum('otherIncome');
  const priorLosses        = getNum('capitalLosses');
  const daysMainResRaw     = parseFloat(document.getElementById('daysMainResidence').value);
  const daysMainRes        = (isMainResidence && !isNaN(daysMainResRaw) && daysMainResRaw > 0)
                               ? daysMainResRaw : null;

  /* — Basic validation — */
  const errors = [];
  if (purchasePrice <= 0 && salePrice <= 0) errors.push('Please enter purchase and sale prices.');
  if (purchaseDate && saleDate && purchaseDate >= saleDate) errors.push('Sale date must be after purchase date.');

  if (errors.length) {
    showError(errors.join(' '));
    return;
  }

  /* ─── STEP 1: Cost Base & Sale Proceeds ─── */
  const costBase       = purchasePrice + stampDuty + purchaseLegal + purchaseOther + capitalImprovements;
  const saleCosts      = agentCommission + saleLegal + saleOther;
  const saleProceeds   = salePrice - saleCosts;

  /* ─── STEP 2: Gross Capital Gain / Loss ─── */
  const grossGain = saleProceeds - costBase;

  /* ─── STEP 3: Holding period ─── */
  let heldDays       = null;
  let heldMonths     = null;
  let heldYears      = null;
  let heldStr        = 'Unknown';
  let held12Months   = false;

  if (purchaseDate && saleDate) {
    heldDays   = daysBetween(purchaseDate, saleDate);
    heldMonths = heldDays / 30.4375;
    heldYears  = heldDays / 365.25;
    held12Months = heldDays >= 365;
    if (heldYears >= 1) {
      const y = Math.floor(heldYears);
      const m = Math.floor((heldYears - y) * 12);
      heldStr = `${y} yr${y !== 1 ? 's' : ''}${m > 0 ? ` ${m} mo` : ''}`;
    } else {
      heldStr = `${Math.floor(heldMonths)} months`;
    }
  }

  /* ─── STEP 4: Main Residence Exemption (property only) ─── */
  let exemptionFraction = 0; // 0 = no exemption, 1 = full exemption, 0..1 = partial
  let isFullyExempt     = false;
  let isPartiallyExempt = false;
  let exemptGain        = 0;
  let gainAfterExemption= grossGain;

  if (assetType === 'property' && isMainResidence && grossGain > 0) {
    if (daysMainRes !== null && heldDays !== null) {
      // Partial exemption: pro-rata formula
      // ATO formula: exempt fraction = days as main residence / total days owned
      exemptionFraction   = Math.min(1, daysMainRes / heldDays);
      isPartiallyExempt   = exemptionFraction > 0 && exemptionFraction < 1;
      isFullyExempt       = exemptionFraction >= 1;
      exemptGain          = grossGain * exemptionFraction;
      gainAfterExemption  = grossGain - exemptGain;
    } else {
      // Full exemption — entire period was main residence
      exemptionFraction   = 1;
      isFullyExempt       = true;
      exemptGain          = grossGain;
      gainAfterExemption  = 0;
    }
  }

  /* ─── STEP 5: Apply Prior Capital Losses ─── */
  let netGainBeforeDiscount = gainAfterExemption;
  let lossesApplied         = 0;

  if (netGainBeforeDiscount > 0 && priorLosses > 0) {
    lossesApplied        = Math.min(priorLosses, netGainBeforeDiscount);
    netGainBeforeDiscount -= lossesApplied;
  }

  // If still a loss (or became 0), carry forward
  const isNetLoss      = netGainBeforeDiscount < 0;
  const carryForward   = isNetLoss ? Math.abs(netGainBeforeDiscount) : 0;

  /* ─── STEP 6: 50% CGT Discount ─── */
  const discountEligible = held12Months && isResident && netGainBeforeDiscount > 0;
  let discountAmount      = 0;
  let netCapitalGain      = netGainBeforeDiscount;

  if (discountEligible) {
    discountAmount  = netGainBeforeDiscount * 0.5;
    netCapitalGain  = netGainBeforeDiscount - discountAmount;
  }

  /* ─── STEP 7: Taxable income & CGT payable ─── */
  const taxableIncomeBase  = otherIncome;
  const totalTaxableIncome = otherIncome + (netCapitalGain > 0 ? netCapitalGain : 0);

  // Tax on base income only (to find marginal impact of CGT)
  const taxOnBaseIncome    = calcTax(taxableIncomeBase);
  const taxOnTotalIncome   = calcTax(totalTaxableIncome);

  // CGT payable = additional tax attributable to the capital gain
  const cgtPayable = Math.max(0, taxOnTotalIncome.total - taxOnBaseIncome.total);

  // Effective CGT rate (tax on gain / gross gain before discount)
  const effectiveCGTRate = (grossGain > 0 && cgtPayable > 0)
    ? cgtPayable / grossGain
    : 0;

  // Marginal rate on the gain slice
  const cgtSliceTax = calcTaxOnSlice(taxableIncomeBase, Math.max(0, netCapitalGain));

  // Bracket breakdown for gain component
  const ladderData = breakdownByBracket(taxableIncomeBase, Math.max(0, netCapitalGain));

  /* ─── STEP 8: Build result object ─── */
  const result = {
    assetType, isResident, isMainResidence, heldStr, held12Months, heldDays,
    costBase, saleCosts, saleProceeds, grossGain,
    exemptionFraction, isFullyExempt, isPartiallyExempt, exemptGain,
    gainAfterExemption, priorLosses, lossesApplied, carryForward,
    discountEligible, discountAmount, netCapitalGain,
    otherIncome, taxableIncomeBase, totalTaxableIncome,
    taxOnBaseIncome, taxOnTotalIncome,
    cgtPayable, effectiveCGTRate, cgtSliceTax,
    ladderData, isNetLoss,
    purchasePrice, stampDuty, purchaseLegal, purchaseOther, capitalImprovements,
    salePrice, agentCommission, saleLegal, saleOther,
  };

  renderResults(result);
}

/* ──────────────────────────────────────────────────────────────
   5. RENDER RESULTS
   ────────────────────────────────────────────────────────────── */

function renderResults(r) {
  const panel = document.getElementById('resultsPanel');
  document.getElementById('resultsPlaceholder').style.display = 'none';
  const content = document.getElementById('resultsContent');
  content.style.display = 'block';
  content.classList.add('fade-in');

  renderSummaryCards(r);
  renderBreakdown(r);
  renderTaxLadder(r);

  // Scroll to results on mobile
  if (window.innerWidth < 900) {
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

/* ── 5a. Summary Cards ── */
function renderSummaryCards(r) {
  const el = document.getElementById('summaryCards');

  if (r.isFullyExempt) {
    el.innerHTML = `
      <div class="summary-card highlight-green" style="grid-column:1/-1">
        <div class="summary-card-label">Result</div>
        <div class="summary-card-value">Fully Exempt</div>
        <div class="summary-card-note">Main residence exemption — no CGT payable</div>
      </div>`;
    return;
  }

  if (r.isNetLoss) {
    el.innerHTML = `
      <div class="summary-card highlight-red" style="grid-column:1/-1">
        <div class="summary-card-label">Net Capital Loss</div>
        <div class="summary-card-value">${fmtCurrency(r.grossGain)}</div>
        <div class="summary-card-note">Carry forward ${fmtCurrency(r.carryForward)} to future years</div>
      </div>`;
    return;
  }

  const cards = [
    {
      label: 'Gross Capital Gain',
      value: fmtCurrency(r.grossGain),
      note: r.isPartiallyExempt
        ? `After ${(r.exemptionFraction * 100).toFixed(1)}% main residence exemption`
        : 'Before discount & losses',
      cls: r.grossGain >= 0 ? 'highlight-green' : 'highlight-red',
    },
    {
      label: 'Net Capital Gain',
      value: fmtCurrency(r.netCapitalGain),
      note: r.discountEligible ? '50% CGT discount applied' : 'No discount — held < 12 months',
      cls: 'highlight-blue',
    },
    {
      label: 'Total Taxable Income',
      value: fmtCurrency(r.totalTaxableIncome),
      note: `${fmtCurrency(r.otherIncome)} other + ${fmtCurrency(r.netCapitalGain)} CGT`,
      cls: 'highlight-gold',
    },
    {
      label: 'CGT Payable',
      value: fmtCurrency(r.cgtPayable),
      note: `Effective CGT rate: ${fmtPct(r.effectiveCGTRate)}`,
      cls: r.cgtPayable > 0 ? 'highlight-red' : 'highlight-green',
    },
  ];

  el.innerHTML = cards.map(c => `
    <div class="summary-card ${c.cls}">
      <div class="summary-card-label">${c.label}</div>
      <div class="summary-card-value">${c.value}</div>
      <div class="summary-card-note">${c.note}</div>
    </div>`).join('');
}

/* ── 5b. Detailed Breakdown ── */
function renderBreakdown(r) {
  const el = document.getElementById('breakdownSection');

  const discountBadge = r.discountEligible
    ? `<span class="badge badge-green">50% Discount Applied</span>`
    : (r.heldDays !== null
        ? `<span class="badge badge-grey">No Discount — Held ${r.heldStr}</span>`
        : `<span class="badge badge-grey">No Discount</span>`);

  const residentBadge = r.isResident
    ? `<span class="badge badge-blue">Australian Resident</span>`
    : `<span class="badge badge-yellow">Non-Resident — No Discount</span>`;

  let alertHTML = '';
  if (r.isFullyExempt) {
    alertHTML = `<div class="alert alert-green"><span class="alert-icon">✅</span>
      <span class="alert-text"><strong>Full main residence exemption applied.</strong> No CGT is payable on this property sale.</span></div>`;
  } else if (r.isPartiallyExempt) {
    alertHTML = `<div class="alert alert-yellow"><span class="alert-icon">⚠️</span>
      <span class="alert-text"><strong>Partial main residence exemption:</strong> ${(r.exemptionFraction * 100).toFixed(2)}% of the gain is exempt (pro-rata based on days as main residence).</span></div>`;
  }
  if (r.isNetLoss && !r.isFullyExempt) {
    alertHTML += `<div class="alert alert-red"><span class="alert-icon">📉</span>
      <span class="alert-text"><strong>Net capital loss of ${fmtCurrency(r.carryForward)}.</strong> This cannot offset other income. Carry it forward to reduce future capital gains.</span></div>`;
  }
  if (!r.discountEligible && r.heldDays !== null && r.heldDays < 365 && r.netCapitalGain > 0) {
    alertHTML += `<div class="alert alert-yellow"><span class="alert-icon">⏰</span>
      <span class="alert-text"><strong>Asset held for ${r.heldStr}.</strong> To qualify for the 50% CGT discount you must hold for at least 12 months.</span></div>`;
  }

  el.innerHTML = `
    ${alertHTML}
    <div class="breakdown-title">📊 Calculation Breakdown ${discountBadge} ${residentBadge}</div>
    <table class="breakdown-table">
      <tr><td>Sale Price</td><td>${fmtCurrency(r.salePrice)}</td></tr>
      <tr><td style="padding-left:1rem;color:var(--text-muted)">− Agent Commission</td><td>−${fmtCurrency(r.agentCommission)}</td></tr>
      <tr><td style="padding-left:1rem;color:var(--text-muted)">− Sale Legal Fees</td><td>−${fmtCurrency(r.saleLegal)}</td></tr>
      <tr><td style="padding-left:1rem;color:var(--text-muted)">− Other Sale Costs</td><td>−${fmtCurrency(r.saleOther)}</td></tr>
      <tr class="total"><td>= Sale Proceeds (Net)</td><td>${fmtCurrency(r.saleProceeds)}</td></tr>

      <tr><td colspan="2" style="padding-top:0.5rem;padding-bottom:0.25rem;color:var(--text-muted);font-size:0.78rem;text-transform:uppercase;letter-spacing:0.05em">Cost Base</td></tr>
      <tr><td style="padding-left:1rem">Purchase Price</td><td>${fmtCurrency(r.purchasePrice)}</td></tr>
      <tr><td style="padding-left:1rem">+ Stamp Duty</td><td>+${fmtCurrency(r.stampDuty)}</td></tr>
      <tr><td style="padding-left:1rem">+ Purchase Legal Fees</td><td>+${fmtCurrency(r.purchaseLegal)}</td></tr>
      <tr><td style="padding-left:1rem">+ Other Purchase Costs</td><td>+${fmtCurrency(r.purchaseOther)}</td></tr>
      <tr><td style="padding-left:1rem">+ Capital Improvements</td><td>+${fmtCurrency(r.capitalImprovements)}</td></tr>
      <tr class="total"><td>= Total Cost Base</td><td>${fmtCurrency(r.costBase)}</td></tr>

      <tr class="total ${r.grossGain >= 0 ? '' : 'loss'}">
        <td>= Gross Capital ${r.grossGain >= 0 ? 'Gain' : 'Loss'}</td>
        <td>${fmtCurrency(r.grossGain)}</td>
      </tr>

      ${r.isPartiallyExempt ? `
        <tr class="exempt"><td>− Main Residence Exemption (${(r.exemptionFraction * 100).toFixed(2)}%)</td><td>−${fmtCurrency(r.exemptGain)}</td></tr>
        <tr><td>= Gain After Exemption</td><td>${fmtCurrency(r.gainAfterExemption)}</td></tr>
      ` : r.isFullyExempt ? `
        <tr class="exempt"><td>− Full Main Residence Exemption (100%)</td><td>−${fmtCurrency(r.exemptGain)}</td></tr>
        <tr class="total"><td>= Taxable Gain</td><td>$0.00</td></tr>
      ` : ''}

      ${r.lossesApplied > 0 ? `
        <tr class="loss"><td>− Prior Capital Losses Applied</td><td>−${fmtCurrency(r.lossesApplied)}</td></tr>
      ` : ''}

      ${r.discountEligible ? `
        <tr class="discount"><td>− 50% CGT Discount (held ${r.heldStr})</td><td>−${fmtCurrency(r.discountAmount)}</td></tr>
      ` : ''}

      <tr class="total">
        <td>= Net Capital Gain (added to income)</td>
        <td>${fmtCurrency(Math.max(0, r.netCapitalGain))}</td>
      </tr>

      <tr><td colspan="2" style="padding-top:0.75rem;padding-bottom:0.25rem;color:var(--text-muted);font-size:0.78rem;text-transform:uppercase;letter-spacing:0.05em">Tax Calculation</td></tr>
      <tr><td>Other Taxable Income</td><td>${fmtCurrency(r.otherIncome)}</td></tr>
      <tr><td>+ Net Capital Gain</td><td>+${fmtCurrency(Math.max(0, r.netCapitalGain))}</td></tr>
      <tr class="total"><td>= Total Taxable Income</td><td>${fmtCurrency(r.totalTaxableIncome)}</td></tr>
      <tr><td>Income Tax (marginal)</td><td>${fmtCurrency(r.taxOnTotalIncome.incomeTax)}</td></tr>
      <tr><td>Medicare Levy (2%)</td><td>${fmtCurrency(r.taxOnTotalIncome.medicare)}</td></tr>
      <tr class="total"><td>Total Tax on Combined Income</td><td>${fmtCurrency(r.taxOnTotalIncome.total)}</td></tr>
      <tr><td>Tax on Other Income Only</td><td>−${fmtCurrency(r.taxOnBaseIncome.total)}</td></tr>
      <tr class="total"><td>= <strong>CGT Payable</strong></td><td><strong>${fmtCurrency(r.cgtPayable)}</strong></td></tr>
      <tr><td>Effective CGT Rate on Gross Gain</td><td>${fmtPct(r.effectiveCGTRate)}</td></tr>
      <tr><td>Effective Rate on Net Gain Slice</td><td>${fmtPct(r.cgtSliceTax.effectiveRate)}</td></tr>
    </table>

    ${r.carryForward > 0 ? `
      <div class="alert alert-blue" style="margin-top:1rem">
        <span class="alert-icon">📌</span>
        <span class="alert-text">
          <strong>Carry-forward losses: ${fmtCurrency(r.carryForward)}</strong><br>
          Unused prior capital losses of ${fmtCurrency(r.priorLosses - r.lossesApplied)} remain. Record these for next year's return.
        </span>
      </div>` : ''}
  `;
}

/* ── 5c. Tax Ladder (bracket visualisation) ── */
function renderTaxLadder(r) {
  const el = document.getElementById('taxLadderSection');
  if (!r.ladderData || r.ladderData.length === 0 || r.netCapitalGain <= 0) {
    el.innerHTML = '';
    return;
  }

  const colorMap = {
    0.00:  'bar-0pct',
    0.19:  'bar-19pct',
    0.325: 'bar-325pct',
    0.37:  'bar-37pct',
    0.45:  'bar-45pct',
  };

  const totalGain = r.netCapitalGain;

  const bars = r.ladderData.map(row => {
    const pct  = Math.min(100, (row.amount / totalGain) * 100);
    const cls  = colorMap[row.rate] || 'bar-0pct';
    return `
      <div class="ladder-bar-wrap">
        <div class="ladder-bar-label">
          <span>${row.label} &mdash; <strong>${(row.rate * 100).toFixed(1)}%</strong> (+ 2% Medicare)</span>
          <span>${fmtCurrency(row.amount)} → tax: ${fmtCurrency(row.taxPaid + row.amount * 0.02)}</span>
        </div>
        <div class="ladder-bar-track">
          <div class="ladder-bar-fill ${cls}" style="width:${pct}%"></div>
        </div>
      </div>`;
  }).join('');

  el.innerHTML = `
    <div class="breakdown-title" style="margin-bottom:0.75rem">📊 Marginal Rate Breakdown on Capital Gain</div>
    ${bars}
    <p style="font-size:0.75rem;color:var(--text-muted);margin-top:0.75rem">
      Bars show how your ${fmtCurrency(r.netCapitalGain)} net capital gain is taxed across marginal brackets.
      Each bracket shows the income tax plus the 2% Medicare Levy.
    </p>`;
}

/* ──────────────────────────────────────────────────────────────
   6. ERROR DISPLAY
   ────────────────────────────────────────────────────────────── */
function showError(msg) {
  const placeholder = document.getElementById('resultsPlaceholder');
  placeholder.innerHTML = `
    <div class="alert alert-red" style="width:100%;text-align:left">
      <span class="alert-icon">❌</span>
      <span class="alert-text"><strong>Please check your inputs:</strong><br>${msg}</span>
    </div>`;
  placeholder.style.display = 'flex';
  document.getElementById('resultsContent').style.display = 'none';
}

/* ──────────────────────────────────────────────────────────────
   7. UI EVENT HANDLERS
   ────────────────────────────────────────────────────────────── */

/* Asset type card selection */
document.querySelectorAll('.asset-card').forEach(card => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.asset-card').forEach(c => c.classList.remove('selected'));
    card.classList.add('selected');
    card.querySelector('input').checked = true;

    // Show/hide main residence toggle
    const assetType = card.dataset.value;
    document.getElementById('mainResidenceRow').style.display =
      assetType === 'property' ? '' : 'none';
    if (assetType !== 'property') {
      document.getElementById('isMainResidence').checked = false;
      document.getElementById('mainResLabel').textContent = 'No';
      document.getElementById('partialResidenceGroup').style.display = 'none';
    }
  });
});

/* Resident toggle */
document.getElementById('isResident').addEventListener('change', function () {
  document.getElementById('residentLabel').textContent = this.checked ? 'Yes' : 'No';
});

/* Main residence toggle */
document.getElementById('isMainResidence').addEventListener('change', function () {
  document.getElementById('mainResLabel').textContent = this.checked ? 'Yes' : 'No';
  document.getElementById('partialResidenceGroup').style.display =
    this.checked ? 'block' : 'none';
});

/* Enter key triggers calculation */
document.addEventListener('keydown', function (e) {
  if (e.key === 'Enter' && document.activeElement.tagName === 'INPUT') {
    calculate();
  }
});

/* Copy crypto address */
function copyAddr(id, btn) {
  const text = document.getElementById(id).textContent.trim();
  navigator.clipboard.writeText(text).then(() => {
    btn.textContent = 'Copied!';
    btn.classList.add('copied');
    setTimeout(() => {
      btn.textContent = 'Copy';
      btn.classList.remove('copied');
    }, 2000);
  }).catch(() => {
    // Fallback
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    btn.textContent = 'Copied!';
    btn.classList.add('copied');
    setTimeout(() => { btn.textContent = 'Copy'; btn.classList.remove('copied'); }, 2000);
  });
}

/* ──────────────────────────────────────────────────────────────
   8. INITIALISATION
   ────────────────────────────────────────────────────────────── */
(function init() {
  // Set default dates: purchase 2 years ago, sale today
  const today    = new Date();
  const twoYears = new Date(today);
  twoYears.setFullYear(today.getFullYear() - 2);

  const fmt = d => d.toISOString().split('T')[0];
  document.getElementById('saleDate').value     = fmt(today);
  document.getElementById('purchaseDate').value = fmt(twoYears);

  // Ensure main residence row visible on load (property selected by default)
  document.getElementById('mainResidenceRow').style.display = '';
})();
