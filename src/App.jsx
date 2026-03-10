import { useState, useMemo } from "react";

const fmt = (n) => n.toLocaleString("fi-FI", { maximumFractionDigits: 0 });

function Slider({ label, value, onChange, min, max, step = 1, unit = "", format, tooltip }) {
  const display = format
    ? format(value)
    : unit === "€"
    ? `€${fmt(value)}`
    : unit === "%"
    ? `${value}%`
    : `${value}${unit}`;
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
        <span style={{ color: "#c4c4c4", fontSize: 13 }}>
          {label}
          {tooltip && (
            <span
              title={tooltip}
              style={{
                marginLeft: 5,
                color: "#555",
                cursor: "help",
                fontSize: 11,
                border: "1px solid #444",
                borderRadius: "50%",
                display: "inline-block",
                width: 15,
                height: 15,
                textAlign: "center",
                lineHeight: "14px",
              }}
            >
              ?
            </span>
          )}
        </span>
        <span style={{ color: "#e8e8e8", fontSize: 13, fontWeight: 600 }}>{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: "100%", accentColor: "#6b8afd" }}
      />
    </div>
  );
}

function ResultCard({ label, value, sublabel, warn }) {
  return (
    <div
      style={{
        background: warn ? "rgba(200,80,60,0.08)" : "rgba(107,138,253,0.06)",
        border: warn ? "1px solid rgba(200,80,60,0.2)" : "1px solid rgba(107,138,253,0.15)",
        borderRadius: 10,
        padding: "14px 16px",
        flex: 1,
        minWidth: 180,
      }}
    >
      <div style={{ color: "#999", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5 }}>
        {label}
      </div>
      <div
        style={{
          color: warn ? "#c85040" : "#6b8afd",
          fontSize: 26,
          fontWeight: 700,
          fontFamily: "'JetBrains Mono', 'SF Mono', monospace",
          marginTop: 4,
        }}
      >
        {value}
      </div>
      {sublabel && <div style={{ color: "#777", fontSize: 11, marginTop: 2 }}>{sublabel}</div>}
    </div>
  );
}

// Finnish capital gains tax: 30% on first €30k, 34% above
function finnishCapGainsTax(grossWithdrawal, costBasisRatio) {
  const gain = grossWithdrawal * (1 - costBasisRatio);
  if (gain <= 0) return 0;
  const tax30 = Math.min(gain, 30000) * 0.30;
  const tax34 = Math.max(0, gain - 30000) * 0.34;
  return tax30 + tax34;
}

// Gross withdrawal needed to net a given amount, given cost basis ratio
function grossForNet(netNeeded, costBasisRatio) {
  let lo = netNeeded, hi = netNeeded * 2;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const tax = finnishCapGainsTax(mid, costBasisRatio);
    if (mid - tax < netNeeded) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// Finnish pension accrual rate by age
function pensionAccrualRate(age) {
  if (age < 53) return 0.015;
  if (age <= 62) return 0.019;
  return 0.015;
}

// Deterministic PRNG (mulberry32)
function mulberry32(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Box-Muller transform for normal distribution
function normalRandom(rng) {
  const u1 = rng();
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1 || 1e-10)) * Math.cos(2 * Math.PI * u2);
}

// Finnish social safety net monthly benefit (simplified)
function safetyNetBenefit(monthsSinceAutomation, grossMonthlySalary, workingYears) {
  // Must have worked to qualify for ansiopäiväraha
  const hasWorkHistory = workingYears >= 0.5;

  // Ansiopäiväraha: ~400 days ≈ 13 months, roughly 58% of salary (after tax), capped
  if (hasWorkHistory && monthsSinceAutomation < 13) {
    const ansio = Math.min(grossMonthlySalary * 0.58, 2500);
    const asumistuki = 400;
    return ansio + asumistuki;
  }

  // After ansiopäiväraha: työmarkkinatuki + asumistuki
  const tyomarkkinatuki = 800;
  const asumistuki = 400;
  return tyomarkkinatuki + asumistuki;
}

// Run a single depletion simulation, recording yearly snapshots
function runDepletion(
  startPortfolio, startContributions, monthlyReturnFn,
  ageAtAutomation, pensionStartAge, netExpPrePension, netExpPostPension,
  taxEnabled, safetyNetEnabled, grossMonthlySalary, workingYears
) {
  let deplete = startPortfolio;
  let depleteContributions = startContributions;
  let months = 0;
  const yearly = [startPortfolio];

  while (deplete > 0 && months < 1200) {
    deplete *= 1 + monthlyReturnFn(months);
    const currentAge = ageAtAutomation + months / 12;
    const hasPension = currentAge >= pensionStartAge;
    let netExpThisMonth = hasPension ? netExpPostPension : netExpPrePension;

    if (safetyNetEnabled) {
      const benefit = safetyNetBenefit(months, grossMonthlySalary, workingYears);
      netExpThisMonth = Math.max(0, netExpThisMonth - benefit);
    }

    if (netExpThisMonth <= 0) {
      // Fill remaining yearly snapshots
      const totalYears = Math.ceil((1200 - months) / 12);
      for (let y = 0; y < totalYears; y++) yearly.push(deplete);
      months = 1200;
      break;
    }

    let grossNeeded = netExpThisMonth;
    if (taxEnabled) {
      const cbr = Math.min(1, depleteContributions / Math.max(1, deplete));
      grossNeeded = grossForNet(netExpThisMonth, cbr);
    }
    deplete -= grossNeeded;
    depleteContributions -= grossNeeded * (taxEnabled ? Math.min(1, depleteContributions / Math.max(1, deplete + grossNeeded)) : 1);
    depleteContributions = Math.max(0, depleteContributions);
    months++;

    if (months % 12 === 0) yearly.push(Math.max(0, deplete));
  }

  return { months, yearly };
}

// Portfolio timeline chart (inline SVG)
function PortfolioChart({ timeline, mcBands, automationYear, lifeExpectancy, pensionStartAge, ageAtAutomation }) {
  const W = 600, H = 280;
  const pad = { top: 20, right: 20, bottom: 40, left: 65 };
  const cw = W - pad.left - pad.right;
  const ch = H - pad.top - pad.bottom;

  const totalYears = lifeExpectancy - ageAtAutomation;
  if (totalYears <= 0) return null;

  const maxVal = Math.max(
    ...timeline.map(v => v),
    ...(mcBands ? mcBands.map(b => b.p90) : [0]),
    1
  );

  const x = (yearIdx) => pad.left + (yearIdx / totalYears) * cw;
  const y = (val) => pad.top + ch - (Math.max(0, val) / maxVal) * ch;

  const pensionYearIdx = Math.max(0, pensionStartAge - ageAtAutomation);

  // Y axis ticks
  const yTicks = [];
  const tickCount = 4;
  for (let i = 0; i <= tickCount; i++) {
    const val = (maxVal / tickCount) * i;
    yTicks.push(val);
  }

  // X axis ticks (every 5 years)
  const xTicks = [];
  for (let yr = 0; yr <= totalYears; yr += 5) xTicks.push(yr);
  if (xTicks[xTicks.length - 1] !== totalYears) xTicks.push(totalYears);

  // Build deterministic line path
  const linePath = timeline.slice(0, totalYears + 1).map((v, i) =>
    `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`
  ).join(" ");

  // MC band paths
  let bandP10P90 = "", bandP25P75 = "", mcMedianPath = "";
  if (mcBands && mcBands.length > 0) {
    const pts = mcBands.slice(0, totalYears + 1);
    const fwd10 = pts.map((b, i) => `${x(i).toFixed(1)},${y(b.p10).toFixed(1)}`).join(" L");
    const rev90 = [...pts].reverse().map((b, i) => `${x(totalYears - i).toFixed(1)},${y(b.p90).toFixed(1)}`).join(" L");
    bandP10P90 = `M${fwd10} L${rev90} Z`;

    const fwd25 = pts.map((b, i) => `${x(i).toFixed(1)},${y(b.p25).toFixed(1)}`).join(" L");
    const rev75 = [...pts].reverse().map((b, i) => `${x(totalYears - i).toFixed(1)},${y(b.p75).toFixed(1)}`).join(" L");
    bandP25P75 = `M${fwd25} L${rev75} Z`;

    mcMedianPath = pts.map((b, i) =>
      `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(b.p50).toFixed(1)}`
    ).join(" ");
  }

  return (
    <div style={{ background: "#1c1c20", borderRadius: 12, padding: "16px 16px 12px", marginBottom: 20 }}>
      <div style={{ color: "#888", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 10 }}>
        Portfolio projection
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: "block" }}>
        {/* Grid lines */}
        {yTicks.map((val, i) => (
          <line key={i} x1={pad.left} x2={W - pad.right} y1={y(val)} y2={y(val)}
            stroke="#2a2a2e" strokeWidth={1} />
        ))}

        {/* MC bands */}
        {mcBands && (
          <>
            <path d={bandP10P90} fill="rgba(107,138,253,0.07)" />
            <path d={bandP25P75} fill="rgba(107,138,253,0.13)" />
            <path d={mcMedianPath} fill="none" stroke="#6b8afd" strokeWidth={1.5}
              strokeDasharray="4,3" opacity={0.6} />
          </>
        )}

        {/* Deterministic line */}
        <path d={linePath} fill="none" stroke="#6b8afd" strokeWidth={2} />

        {/* Pension start marker */}
        {pensionYearIdx > 0 && pensionYearIdx < totalYears && (
          <>
            <line x1={x(pensionYearIdx)} x2={x(pensionYearIdx)} y1={pad.top} y2={H - pad.bottom}
              stroke="#50b464" strokeWidth={1} strokeDasharray="4,3" opacity={0.5} />
            <text x={x(pensionYearIdx)} y={pad.top - 5} fill="#50b464" fontSize={9}
              textAnchor="middle">Pension</text>
          </>
        )}

        {/* Zero line */}
        <line x1={pad.left} x2={W - pad.right} y1={y(0)} y2={y(0)}
          stroke="#444" strokeWidth={0.5} />

        {/* Y axis labels */}
        {yTicks.map((val, i) => (
          <text key={i} x={pad.left - 6} y={y(val) + 3} fill="#666" fontSize={9}
            textAnchor="end">€{fmt(val)}</text>
        ))}

        {/* X axis labels */}
        {xTicks.map((yr, i) => (
          <text key={i} x={x(yr)} y={H - pad.bottom + 16} fill="#666" fontSize={9}
            textAnchor="middle">
            {automationYear + yr}
          </text>
        ))}
        {xTicks.map((yr, i) => (
          <text key={`age-${i}`} x={x(yr)} y={H - pad.bottom + 27} fill="#555" fontSize={8}
            textAnchor="middle">
            age {ageAtAutomation + yr}
          </text>
        ))}

        {/* Legend */}
        {mcBands && (
          <>
            <line x1={pad.left} x2={pad.left + 20} y1={pad.top + 4} y2={pad.top + 4}
              stroke="#6b8afd" strokeWidth={2} />
            <text x={pad.left + 24} y={pad.top + 7} fill="#888" fontSize={9}>Deterministic</text>
            <line x1={pad.left + 110} x2={pad.left + 130} y1={pad.top + 4} y2={pad.top + 4}
              stroke="#6b8afd" strokeWidth={1.5} strokeDasharray="4,3" opacity={0.6} />
            <text x={pad.left + 134} y={pad.top + 7} fill="#888" fontSize={9}>MC median</text>
            <rect x={pad.left + 210} y={pad.top} width={10} height={8} fill="rgba(107,138,253,0.13)" />
            <text x={pad.left + 224} y={pad.top + 7} fill="#888" fontSize={9}>25th–75th</text>
            <rect x={pad.left + 300} y={pad.top} width={10} height={8} fill="rgba(107,138,253,0.07)" />
            <text x={pad.left + 314} y={pad.top + 7} fill="#888" fontSize={9}>10th–90th</text>
          </>
        )}
      </svg>
    </div>
  );
}

export default function AutomationSurvivalCalc() {
  const [age, setAge] = useState(25);
  const [automationYear, setAutomationYear] = useState(2038);
  const [currentPortfolio, setCurrentPortfolio] = useState(20000);
  const [yearsUntilWork, setYearsUntilWork] = useState(0);
  const [monthlySavings, setMonthlySavings] = useState(1800);
  const [grossMonthlySalary, setGrossMonthlySalary] = useState(3500);

  const [realReturn, setRealReturn] = useState(5);
  const [withdrawalRate, setWithdrawalRate] = useState(3.5);
  const [monthlyExpenses, setMonthlyExpenses] = useState(1200);
  const [lifeExpectancy, setLifeExpectancy] = useState(90);
  const [incomeReduction, setIncomeReduction] = useState(100);
  const [taxEnabled, setTaxEnabled] = useState(true);
  const [monteCarloEnabled, setMonteCarloEnabled] = useState(false);
  const [returnVolatility, setReturnVolatility] = useState(15);
  const [safetyNetEnabled, setSafetyNetEnabled] = useState(false);

  const currentYear = 2026;
  const pensionStartAge = 65;

  const results = useMemo(() => {
    const yearsUntilAutomation = Math.max(0, automationYear - currentYear);
    const ageAtAutomation = age + yearsUntilAutomation;
    const retirementYears = Math.max(0, lifeExpectancy - ageAtAutomation);

    const r = realReturn / 100;
    const monthlyR = Math.pow(1 + r, 1 / 12) - 1;

    const studentYears = Math.min(yearsUntilWork, yearsUntilAutomation);
    let portfolio = currentPortfolio;
    let totalContributions = currentPortfolio;
    for (let m = 0; m < studentYears * 12; m++) {
      portfolio *= 1 + monthlyR;
    }

    const workingYears = Math.max(0, yearsUntilAutomation - yearsUntilWork);
    for (let m = 0; m < workingYears * 12; m++) {
      portfolio *= 1 + monthlyR;
      portfolio += monthlySavings;
      totalContributions += monthlySavings;
    }

    const portfolioAtAutomation = portfolio;
    const costBasisRatio = Math.min(1, totalContributions / Math.max(1, portfolioAtAutomation));

    // Finnish pension accrual from working years
    let monthlyPension = 0;
    const annualPensionableSalary = grossMonthlySalary * 12;
    const workStartAge = age + yearsUntilWork;
    for (let y = 0; y < workingYears; y++) {
      const ageThisYear = workStartAge + y;
      const rate = pensionAccrualRate(ageThisYear);
      monthlyPension += (annualPensionableSalary * rate) / 12;
    }
    const yearsUntilPension = Math.max(0, pensionStartAge - ageAtAutomation);

    // Partial automation: residual monthly income after automation
    const residualIncome = grossMonthlySalary * (1 - incomeReduction / 100);

    // Net monthly expenses = expenses - residual income - pension (when applicable)
    const netExpensesPrePension = Math.max(0, monthlyExpenses - residualIncome);
    const netExpensesPostPension = Math.max(0, monthlyExpenses - residualIncome - monthlyPension);

    // Tax-adjusted needed portfolio
    const annualNetExpensesPrePension = netExpensesPrePension * 12;
    let annualGrossNeededPrePension = annualNetExpensesPrePension;
    if (taxEnabled && costBasisRatio < 1) {
      annualGrossNeededPrePension = grossForNet(annualNetExpensesPrePension, costBasisRatio);
    }
    const neededPortfolio = annualGrossNeededPrePension / (withdrawalRate / 100);

    // Sustainable monthly income (net, after tax)
    const annualGrossWithdrawal = portfolioAtAutomation * (withdrawalRate / 100);
    let annualNetWithdrawal = annualGrossWithdrawal;
    if (taxEnabled) {
      const tax = finnishCapGainsTax(annualGrossWithdrawal, costBasisRatio);
      annualNetWithdrawal = annualGrossWithdrawal - tax;
    }
    const sustainableMonthly = annualNetWithdrawal / 12 + residualIncome;

    // Deterministic depletion simulation
    const constReturn = () => monthlyR;
    const depletion = runDepletion(
      portfolioAtAutomation, totalContributions, constReturn,
      ageAtAutomation, pensionStartAge, netExpensesPrePension, netExpensesPostPension,
      taxEnabled, safetyNetEnabled, grossMonthlySalary, workingYears
    );
    const yearsLasts = depletion.months / 12;
    const timeline = depletion.yearly;

    // Monte Carlo simulation
    let monteCarlo = null;
    if (monteCarloEnabled) {
      const N = 300;
      const annualVol = returnVolatility / 100;
      const monthlyVol = annualVol / Math.sqrt(12);
      const seed = Math.round(age * 1000 + automationYear * 100 + currentPortfolio * 0.01 + monthlySavings + realReturn * 10 + returnVolatility);
      const rng = mulberry32(seed);

      const maxYears = Math.min(retirementYears, 100);
      const simDepletionMonths = [];
      const simYearly = []; // [simIdx][yearIdx]

      for (let sim = 0; sim < N; sim++) {
        // Pre-generate this sim's monthly returns
        const monthlyReturnFn = () => {
          const z = normalRandom(rng);
          return Math.pow(1 + r + annualVol * z, 1 / 12) - 1;
        };
        // Use a closure that generates returns on the fly
        let callCount = 0;
        const returns = [];
        const getReturn = () => {
          if (callCount >= returns.length) {
            returns.push(monthlyReturnFn());
          }
          return returns[callCount++];
        };

        const result = runDepletion(
          portfolioAtAutomation, totalContributions, getReturn,
          ageAtAutomation, pensionStartAge, netExpensesPrePension, netExpensesPostPension,
          taxEnabled, safetyNetEnabled, grossMonthlySalary, workingYears
        );
        simDepletionMonths.push(result.months);
        simYearly.push(result.yearly);
      }

      // Compute percentiles for depletion time
      simDepletionMonths.sort((a, b) => a - b);
      const pct = (arr, p) => arr[Math.floor(arr.length * p)] || arr[arr.length - 1];
      const mcYearsP10 = pct(simDepletionMonths, 0.10) / 12;
      const mcYearsP50 = pct(simDepletionMonths, 0.50) / 12;
      const mcYearsP90 = pct(simDepletionMonths, 0.90) / 12;

      // Compute percentile bands per year
      const mcBands = [];
      for (let yr = 0; yr <= maxYears; yr++) {
        const vals = simYearly.map(s => s[yr] !== undefined ? s[yr] : 0).sort((a, b) => a - b);
        mcBands.push({
          p10: pct(vals, 0.10),
          p25: pct(vals, 0.25),
          p50: pct(vals, 0.50),
          p75: pct(vals, 0.75),
          p90: pct(vals, 0.90),
        });
      }

      monteCarlo = { mcYearsP10, mcYearsP50, mcYearsP90, mcBands };
    }

    // Needed monthly savings (binary search)
    let lo = 0, hi = 20000, neededSavings = null;
    if (workingYears > 0) {
      for (let iter = 0; iter < 100; iter++) {
        const mid = (lo + hi) / 2;
        let p = currentPortfolio;
        for (let m = 0; m < studentYears * 12; m++) p *= 1 + monthlyR;
        for (let m = 0; m < workingYears * 12; m++) {
          p *= 1 + monthlyR;
          p += mid;
        }
        if (p < neededPortfolio) lo = mid;
        else hi = mid;
      }
      neededSavings = Math.ceil((lo + hi) / 2);
    }

    // Needed return (binary search)
    let loR = -0.05, hiR = 0.40;
    for (let iter = 0; iter < 100; iter++) {
      const midR = (loR + hiR) / 2;
      const mR = Math.pow(1 + Math.max(0, midR), 1 / 12) - 1;
      let p = currentPortfolio;
      for (let m = 0; m < studentYears * 12; m++) p *= 1 + mR;
      for (let m = 0; m < workingYears * 12; m++) {
        p *= 1 + mR;
        p += monthlySavings;
      }
      if (p < neededPortfolio) loR = midR;
      else hiR = midR;
    }
    const neededReturn = ((loR + hiR) / 2) * 100;

    // Effective tax rate on withdrawals
    const effectiveTaxRate = taxEnabled && annualGrossWithdrawal > 0
      ? (finnishCapGainsTax(annualGrossWithdrawal, costBasisRatio) / annualGrossWithdrawal) * 100
      : 0;

    // Safety net summary for display
    const safetyNetSummary = safetyNetEnabled ? {
      ansioMonthly: Math.min(grossMonthlySalary * 0.58, 2500),
      ansioMonths: workingYears >= 0.5 ? 13 : 0,
      tyomarkkinatuki: 800,
      asumistuki: 400,
    } : null;

    return {
      yearsUntilAutomation,
      ageAtAutomation,
      retirementYears,
      workingYears,
      portfolioAtAutomation,
      neededPortfolio,
      sustainableMonthly,
      neededSavings,
      yearsLasts: yearsLasts >= 100 ? "100+" : yearsLasts.toFixed(1),
      gap: neededPortfolio - portfolioAtAutomation,
      neededReturn,
      monthlyPension,
      yearsUntilPension,
      costBasisRatio,
      effectiveTaxRate,
      residualIncome,
      netExpensesPrePension,
      netExpensesPostPension,
      timeline,
      monteCarlo,
      safetyNetSummary,
    };
  }, [age, automationYear, currentPortfolio, yearsUntilWork, monthlySavings, grossMonthlySalary, realReturn, withdrawalRate, monthlyExpenses, lifeExpectancy, incomeReduction, taxEnabled, monteCarloEnabled, returnVolatility, safetyNetEnabled]);

  const shortfall = results.gap > 0;

  return (
    <div
      style={{
        background: "#141417",
        color: "#e8e8e8",
        minHeight: "100vh",
        fontFamily: "'Inter', -apple-system, sans-serif",
        padding: "32px 20px",
      }}
    >
      <div style={{ maxWidth: 640, margin: "0 auto" }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: "#fff", marginBottom: 4, letterSpacing: -0.5 }}>
          Automation Survival Calculator
        </h1>
        <p style={{ color: "#777", fontSize: 13, marginBottom: 28, lineHeight: 1.5 }}>
          How much do you need invested to sustain yourself if automation reduces or eliminates your income?
          All figures in real (inflation-adjusted) terms. Includes Finnish capital gains tax and pension accrual.
        </p>

        <div
          style={{
            background: "#1c1c20",
            borderRadius: 12,
            padding: "14px 16px",
            marginBottom: 20,
            display: "flex",
            gap: 24,
            flexWrap: "wrap",
          }}
        >
          <div>
            <span style={{ color: "#666", fontSize: 11 }}>WORK YEARS</span>
            <div style={{ color: "#e8e8e8", fontSize: 16, fontWeight: 600 }}>{results.workingYears}</div>
          </div>
          <div>
            <span style={{ color: "#666", fontSize: 11 }}>AGE AT AUTOMATION</span>
            <div style={{ color: "#e8e8e8", fontSize: 16, fontWeight: 600 }}>{results.ageAtAutomation}</div>
          </div>
          <div>
            <span style={{ color: "#666", fontSize: 11 }}>YEARS TO FUND</span>
            <div style={{ color: "#e8e8e8", fontSize: 16, fontWeight: 600 }}>{results.retirementYears}</div>
          </div>
          {results.monthlyPension > 0 && (
            <div>
              <span style={{ color: "#666", fontSize: 11 }}>PENSION AT 65</span>
              <div style={{ color: "#e8e8e8", fontSize: 16, fontWeight: 600 }}>€{fmt(results.monthlyPension)}/mo</div>
            </div>
          )}
        </div>

        <div style={{ background: "#1c1c20", borderRadius: 12, padding: "20px 20px 8px", marginBottom: 20 }}>
          <div style={{ color: "#888", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 14 }}>
            Your situation
          </div>
          <Slider label="Your age" value={age} onChange={setAge} min={18} max={50} unit=" yrs" />
          <Slider
            label="Expected automation year"
            value={automationYear}
            onChange={setAutomationYear}
            min={2027}
            max={2060}
            format={(v) => `${v} (${v - currentYear} yrs from now)`}
          />
          <Slider
            label="Income reduction at automation"
            value={incomeReduction}
            onChange={setIncomeReduction}
            min={0}
            max={100}
            step={10}
            unit="%"
            tooltip="100% = full job loss. Lower values model partial automation (reduced hours/wages)."
          />
          <Slider label="Current portfolio" value={currentPortfolio} onChange={setCurrentPortfolio} min={0} max={200000} step={1000} unit="€" />
          <Slider label="Years until you start working" value={yearsUntilWork} onChange={setYearsUntilWork} min={0} max={6} unit=" yrs" />
          <Slider
            label="Gross monthly salary"
            value={grossMonthlySalary}
            onChange={setGrossMonthlySalary}
            min={2000}
            max={8000}
            step={100}
            unit="€"
            tooltip="Used for pension accrual and residual income calculations."
          />
          <Slider label="Monthly savings once working" value={monthlySavings} onChange={setMonthlySavings} min={0} max={5000} step={50} unit="€" />
        </div>

        <div style={{ background: "#1c1c20", borderRadius: 12, padding: "20px 20px 8px", marginBottom: 20 }}>
          <div style={{ color: "#888", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 14 }}>
            Assumptions
          </div>
          <Slider label="Real annual return (after inflation)" value={realReturn} onChange={setRealReturn} min={0} max={20} step={0.5} unit="%" />
          <Slider label="Safe withdrawal rate" value={withdrawalRate} onChange={setWithdrawalRate} min={2} max={6} step={0.5} unit="%" />
          <Slider label="Monthly expenses at automation (today's €)" value={monthlyExpenses} onChange={setMonthlyExpenses} min={500} max={3000} step={50} unit="€" />
          <Slider label="Life expectancy" value={lifeExpectancy} onChange={setLifeExpectancy} min={75} max={100} unit=" yrs" />
          <div style={{ marginBottom: 16 }}>
            <label style={{ color: "#c4c4c4", fontSize: 13, display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={taxEnabled}
                onChange={(e) => setTaxEnabled(e.target.checked)}
                style={{ accentColor: "#6b8afd" }}
              />
              Finnish capital gains tax on withdrawals (30% / 34%)
            </label>
          </div>
          <div style={{ marginBottom: 16 }}>
            <label style={{ color: "#c4c4c4", fontSize: 13, display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={safetyNetEnabled}
                onChange={(e) => setSafetyNetEnabled(e.target.checked)}
                style={{ accentColor: "#6b8afd" }}
              />
              Finnish social safety net (unemployment benefits + housing allowance)
            </label>
          </div>
          <div style={{ marginBottom: 16 }}>
            <label style={{ color: "#c4c4c4", fontSize: 13, display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={monteCarloEnabled}
                onChange={(e) => setMonteCarloEnabled(e.target.checked)}
                style={{ accentColor: "#6b8afd" }}
              />
              Monte Carlo simulation (volatile returns)
            </label>
          </div>
          {monteCarloEnabled && (
            <Slider
              label="Return volatility (std deviation)"
              value={returnVolatility}
              onChange={setReturnVolatility}
              min={5}
              max={30}
              step={1}
              unit="%"
              tooltip="Annual standard deviation of returns. ~15% is typical for a global equity portfolio."
            />
          )}
        </div>

        {/* Safety net info panel */}
        {safetyNetEnabled && results.safetyNetSummary && (
          <div
            style={{
              background: "#1c1c20",
              borderRadius: 12,
              padding: "14px 16px",
              marginBottom: 20,
              fontSize: 13,
              color: "#999",
              lineHeight: 1.7,
            }}
          >
            <div style={{ color: "#888", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 8 }}>
              Social safety net (estimated)
            </div>
            {results.safetyNetSummary.ansioMonths > 0 && (
              <div>
                Ansiopaivaraha (~{results.safetyNetSummary.ansioMonths} months):{" "}
                <span style={{ color: "#e8e8e8", fontWeight: 600 }}>€{fmt(results.safetyNetSummary.ansioMonthly)}/mo</span>
              </div>
            )}
            <div>
              Tyomarkkinatuki (after):{" "}
              <span style={{ color: "#e8e8e8", fontWeight: 600 }}>€{fmt(results.safetyNetSummary.tyomarkkinatuki)}/mo</span>
            </div>
            <div>
              Asumistuki (housing allowance):{" "}
              <span style={{ color: "#e8e8e8", fontWeight: 600 }}>€{fmt(results.safetyNetSummary.asumistuki)}/mo</span>
            </div>
            <div style={{ color: "#666", fontSize: 11, marginTop: 6 }}>
              Simplified model. Actual benefits depend on work history, municipality, household size, and asset tests.
              Ansiopaivaraha requires membership in an unemployment fund.
            </div>
          </div>
        )}

        {(results.residualIncome > 0 || results.monthlyPension > 0) && (
          <div
            style={{
              background: "#1c1c20",
              borderRadius: 12,
              padding: "14px 16px",
              marginBottom: 20,
              fontSize: 13,
              color: "#999",
              lineHeight: 1.7,
            }}
          >
            <div style={{ color: "#888", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 8 }}>
              Income breakdown after automation
            </div>
            {results.residualIncome > 0 && (
              <div>
                Residual income: <span style={{ color: "#e8e8e8", fontWeight: 600 }}>€{fmt(results.residualIncome)}/mo</span>
                {" "}({100 - incomeReduction}% of salary)
              </div>
            )}
            {results.monthlyPension > 0 && (
              <div>
                Pension (from age {pensionStartAge}): <span style={{ color: "#e8e8e8", fontWeight: 600 }}>€{fmt(results.monthlyPension)}/mo</span>
              </div>
            )}
            <div style={{ marginTop: 4 }}>
              Net expenses from portfolio: <span style={{ color: "#e8e8e8", fontWeight: 600 }}>€{fmt(results.netExpensesPrePension)}/mo</span>
              {results.monthlyPension > 0 && results.yearsUntilPension > 0 && (
                <span> (€{fmt(results.netExpensesPostPension)}/mo after pension starts)</span>
              )}
            </div>
            {taxEnabled && results.effectiveTaxRate > 0 && (
              <div style={{ marginTop: 4 }}>
                Effective tax rate on withdrawals: <span style={{ color: "#e8e8e8", fontWeight: 600 }}>{results.effectiveTaxRate.toFixed(1)}%</span>
                <span style={{ color: "#666" }}> (cost basis {(results.costBasisRatio * 100).toFixed(0)}% of portfolio)</span>
              </div>
            )}
          </div>
        )}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
          <ResultCard
            label="Portfolio at automation"
            value={`€${fmt(results.portfolioAtAutomation)}`}
            sublabel={`after ${results.workingYears} yrs of work`}
          />
          <ResultCard
            label="Portfolio needed"
            value={`€${fmt(results.neededPortfolio)}`}
            sublabel={`${withdrawalRate}% SWR${taxEnabled ? " (tax-adjusted)" : ""}`}
          />
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
          <ResultCard
            label="Sustainable monthly income"
            value={`€${fmt(results.sustainableMonthly)}`}
            sublabel={taxEnabled ? "net after tax + residual income" : "from portfolio + residual income"}
            warn={results.sustainableMonthly < monthlyExpenses}
          />
          <ResultCard
            label="Portfolio lasts"
            value={`${results.yearsLasts} yrs`}
            sublabel={
              results.monteCarlo
                ? `MC 10th–90th: ${results.monteCarlo.mcYearsP10 >= 100 ? "100+" : results.monteCarlo.mcYearsP10.toFixed(0)}–${results.monteCarlo.mcYearsP90 >= 100 ? "100+" : results.monteCarlo.mcYearsP90.toFixed(0)} yrs`
                : `at €${fmt(monthlyExpenses)}/mo spending`
            }
            warn={parseFloat(results.yearsLasts) < results.retirementYears}
          />
        </div>

        {/* Portfolio timeline chart */}
        <PortfolioChart
          timeline={results.timeline}
          mcBands={results.monteCarlo ? results.monteCarlo.mcBands : null}
          automationYear={automationYear}
          lifeExpectancy={lifeExpectancy}
          pensionStartAge={pensionStartAge}
          ageAtAutomation={results.ageAtAutomation}
        />

        {shortfall && (
          <div
            style={{
              background: "#1c1c20",
              borderRadius: 12,
              padding: 20,
              marginBottom: 20,
              borderLeft: "3px solid #c85040",
            }}
          >
            <div style={{ color: "#c85040", fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
              Shortfall: €{fmt(results.gap)}
            </div>
            <div style={{ color: "#999", fontSize: 13, lineHeight: 1.6 }}>
              {results.neededSavings !== null && (
                <div>
                  To close the gap, you'd need to save{" "}
                  <span style={{ color: "#e8e8e8", fontWeight: 600 }}>€{fmt(results.neededSavings)}/mo</span>{" "}
                  once working (at {realReturn}% real returns).
                </div>
              )}
              <div style={{ marginTop: 6 }}>
                Or, keeping savings at €{fmt(monthlySavings)}/mo, you'd need{" "}
                <span style={{ color: "#e8e8e8", fontWeight: 600 }}>
                  {results.neededReturn > 40 ? ">40" : results.neededReturn.toFixed(1)}% real annual returns
                </span>.
              </div>
            </div>
          </div>
        )}

        {!shortfall && (
          <div
            style={{
              background: "rgba(80,180,100,0.08)",
              border: "1px solid rgba(80,180,100,0.2)",
              borderRadius: 12,
              padding: 20,
              marginBottom: 20,
            }}
          >
            <div style={{ color: "#50b464", fontSize: 13, fontWeight: 600 }}>
              On track — projected portfolio exceeds target by €{fmt(-results.gap)}
            </div>
          </div>
        )}

        <div style={{ color: "#555", fontSize: 11, lineHeight: 1.6, marginTop: 8 }}>
          Simplified model. Assumes constant real returns (actual returns are volatile — enable Monte Carlo for stochastic simulation),
          constant savings rate, and plans to age {lifeExpectancy}. Finnish capital gains tax modeled as 30% on
          first €30k gains, 34% above. Pension accrual uses TyEL rates (1.5% under 53, 1.9% for 53–62).
          Safety net benefits are rough approximations — actual amounts depend on work history, fund membership, municipality, and means testing.
          Does not model partial withdrawal tax optimization (timing gains across years) or the possibility that
          automation may be more gradual than modeled.
        </div>
      </div>
    </div>
  );
}
