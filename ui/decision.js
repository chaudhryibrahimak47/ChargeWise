/* Decision evidence and one-shot navigation for the replay iframe. */
function adjustScenario() {
  const settings = $('#scenario-settings'),
    details = $('#settings-details');
  if (!settings || !details) return;
  settingsExpanded = true;
  details.open = true;
  clearTimeout(settingsFlash);
  settings.classList.add('settings-highlight');
  // Scroll the iframe document itself only after opening the collapsed content.
  requestAnimationFrame(() => {
    scrollToElement('#scenario-settings', '#cap');
  });
  settingsFlash = setTimeout(() => settings.classList.remove('settings-highlight'), 1700);
}

function finishScenarioNavigation() {
  if (!scenarioNavigation) return;
  requestAnimationFrame(() => {
    if (!scenarioNavigation) return;
    if (page === 3) scrollToElement('#scenario-comparison', '#scenario-comparison');
    scenarioNavigation = false;
  });
}

function scenarioAudit(base, chosen) {
  const a = D.audit.Immediate,
    b = D.audit[policy],
    f = forecastDay();
  const policyName = policy === 'Forecast guided' ? 'Forecast guided' : policy;
  const hours = arr => arr.length ? arr.map(h => clock(D.start + h * HOUR)).join(', ') : 'None';
  const tariffDifference = b.tariff_window_energy - a.tariff_window_energy;
  const costDifference = chosen.cost - base.cost;
  const noRes = metric('No reservation');
  const guide = metric('Forecast guided');
  const differences = D.load['Forecast guided'].map((kw, h) => Math.abs(kw - D.load['No reservation'][h]));
  const strongest = differences.indexOf(Math.max(...differences));
  return '<section class="panel scenario-evidence"><h2>Why did the schedules differ?</h2><p class="sub">Selected 24-hour replay · the same connected sessions and constraints</p>' +
    '<div class="audit-grid"><div><b>Capacity and deadlines</b><p>Immediate touched the ' + D.capacity + ' kW limit in ' + a.binding + ' hour(s); ' + policyName + ' in ' + b.binding + '. ' + fmt(a.requested) + ' kWh was requested by ' + (base.departures ?? 0) + ' departing drivers. ' + a.shortfall_drivers + ' immediate vs ' + b.shortfall_drivers + ' selected-policy drivers left with unmet energy. ' + D.scope.early_departures + ' of ' + D.scope.observed_departures + ' observed departures preceded their last known or estimated deadline by at least one hour.</p><small>Selected-policy limit hours: ' + hours(b.peak_hours) + '</small></div>' +
    '<div><b>Tariff timing</b><p>During 4–9 PM, ' + policyName + ' delivered ' + fmt(b.tariff_window_energy) + ' kWh vs ' + fmt(a.tariff_window_energy) + ' kWh under immediate (' + signed(tariffDifference) + ' kWh). ' + (D.flat ? 'The flat tariff applies one rate all day.' : 'That window carries the assumed higher energy price.') + '</p><small>Energy-bill difference: ' + signed(costDifference, 2) + ' USD</small></div>' +
    '<div><b>Forecast reservation</b><p>Forecast guided and the same optimizer without reservation delivered ' + fmt(guide.energy_served_window) + ' vs ' + fmt(noRes.energy_served_window) + ' kWh. ' + D.arrivalModel + ' estimates future cohorts. The largest hourly change between these two policies occurred at ' + clock(D.start + strongest * HOUR) + ' (' + fmt(D.load['Forecast guided'][strongest]) + ' vs ' + fmt(D.load['No reservation'][strongest]) + ' kW).</p><small>Known requests and departure windows constrain allocations.</small></div></div>' +
    chartNote('The energy model predicts ' + fmt(f.energy) + ' kWh of historical consumption over 24 elapsed hours. The scheduler allocates estimated or recorded driver requests for ' + D.scope.sessions + ' overlapping sessions, including ' + D.scope.carry_in + ' arriving before the origin and ' + D.scope.carry_out + ' continuing beyond it. ' + D.scope.estimated_departures + ' departure times are estimated. These quantities have different targets and boundary effects.') +
    '<details><summary>Matched selected-day policy details</summary>' + table(['Policy', 'Peak (kW)', 'Limit hours', 'Served (kWh)', '4–9 PM (kWh)', 'Cost (USD)', 'Unmet (kWh)', 'Fully served'], D.metrics.map(r => [r.policy, fmt(r.peak_kw), D.audit[r.policy].binding, fmt(r.energy_served_window), fmt(D.audit[r.policy].tariff_window_energy), money(r.cost), fmt(r.unmet_kwh), pct(r.fully_served)])) + '</details></section>';
}

function fullPeriodEvidence() {
  const base = held('Immediate'),
    guide = held('Forecast guided'),
    weekly = held('Weekly naive reservation');
  const match = S.dailyComparisons.find(r => r.policy === 'Forecast guided' && r.baseline === 'Immediate');
  const naive = S.dailyComparisons.find(r => r.policy === 'Forecast guided' && r.baseline === 'Weekly naive reservation');
  const comparisons = S.dailyComparisons.filter(r => r.baseline === 'Immediate');
  const bar = r => '<div class="day-bar" aria-label="' + r.lower + ' lower, ' + r.equal + ' equal, ' + r.higher + ' higher">' + [
    [r.lower, 'lower'],
    [r.equal, 'equal'],
    [r.higher, 'higher']
  ].map(([n, c]) => '<i class="' + c + '" style="width:' + 100 * n / r.days + '%" title="' + n + ' ' + c + '"></i>').join('') + '</div>';
  return '<section class="panel full-evidence"><div class="scope-label"><span></span>Held-out experiment · default 60 kW · November–December 2019</div><h2>Does it help over the whole test period?</h2>' + chartNote('Forecast guided had a lower daily peak on ' + match.lower + ' days, the same peak on ' + match.equal + ' and a higher peak on ' + match.higher + ' of ' + match.days + ' matched local calendar days. Both policies reached 60 kW over the period.') +
    '<div class="full-grid"><div class="day-box"><h3>Daily peak relative to immediate</h3><div class="day-legend"><span><i class="lower"></i>Lower</span><span><i class="equal"></i>Equal</span><span><i class="higher"></i>Higher</span></div>' + comparisons.map(r => '<div class="day-row"><span>' + r.policy + '</span>' + bar(r) + '<b>' + r.lower + ' / ' + r.equal + ' / ' + r.higher + '</b></div>').join('') + '</div>' +
    '<div class="day-box"><h3>Service and cost trade-off</h3><div class="pair-stat"><span>Immediate</span><b>' + pct(base.fully_served) + '</b><small>' + money(base.cost) + '</small></div><div class="pair-stat"><span>Forecast guided</span><b>' + pct(guide.fully_served) + '</b><small>' + money(guide.cost) + '</small></div><p class="note">Forecast guided cost ' + money(Math.abs(guide.cost - base.cost)) + ' ' + (guide.cost > base.cost ? 'more' : 'less') + ' and delivered ' + fmt(Math.abs(guide.energy_served_window - base.energy_served_window)) + ' kWh ' + (guide.energy_served_window > base.energy_served_window ? 'more' : 'less') + '.</p></div></div>' +
    '<div class="naive-compare"><b>Does the choice of arrival forecast matter?</b><p>Against weekly-naïve reservation, forecast-guided scheduling had ' + naive.lower + ' lower, ' + naive.equal + ' equal and ' + naive.higher + ' higher daily peaks. It cost ' + money(Math.abs(guide.cost - weekly.cost)) + ' ' + (guide.cost < weekly.cost ? 'less' : 'more') + ' and delivered ' + fmt(Math.abs(guide.energy_served_window - weekly.energy_served_window)) + ' kWh ' + (guide.energy_served_window < weekly.energy_served_window ? 'less' : 'more') + '. Compare cost alongside service: ' + pct(guide.fully_served) + ' vs ' + pct(weekly.fully_served) + ' fully served.</p></div>' +
    '<details><summary>All policy metrics and daily peak counts</summary>' + table(['Strategy', 'Bill', 'Cost Δ', 'Peak (kW)', 'Served (kWh)', 'Energy Δ (kWh)', 'Unmet (kWh)', 'Fully served', 'Lower / equal / higher'], S.performance.map(r => {
      const c = comparisons.find(c => c.policy === r.policy);
      return [r.policy, money(r.cost), signed(r.cost - base.cost, 2), fmt(r.peak_kw), fmt(r.energy_served_window), signed(r.energy_served_window - base.energy_served_window), fmt(r.unmet_kwh), pct(r.fully_served), c ? c.lower + ' / ' + c.equal + ' / ' + c.higher : 'Reference'];
    })) + '</details><p class="note">Calendar-day peaks use the complete saved test interval, including the 25-hour autumn clock-change day. Cost is the assumed electricity bill; the delivered-energy and departure-request metrics measure service.</p></section>';
}
