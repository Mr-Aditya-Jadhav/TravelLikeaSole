import type { Trip, TravelStyle } from '../src/lib/planner.ts';
import { tripDays, budgetTotal } from '../src/lib/planner.ts';
import type { Candidate } from '../src/lib/research.ts';
export function structuredEligible(c: Candidate, s: TravelStyle) {
  const mobility = s.mobility;
  if (mobility?.maxWalkingMinutesPerDay && c.walkingMinutes === null) return false;
  if (mobility?.stepFreeRequired || mobility?.stairs === 'avoid')
    if (c.stepFree !== true) return false;
  if (
    mobility?.maxContinuousWalkingMinutes &&
    (c.walkingMinutes === null || c.walkingMinutes > mobility.maxContinuousWalkingMinutes)
  )
    return false;
  if (
    c.category === 'food' &&
    ((s.foodSafety?.allergies.length || 0) > 0 || (s.foodSafety?.exclusions.length || 0) > 0)
  )
    return false;
  if (
    s.excludedExperiences?.some((v) =>
      (c.name + ' ' + c.description).toLowerCase().includes(v.toLowerCase()),
    )
  )
    return false;
  if (/hike|trek/i.test(c.name + ' ' + c.description)) {
    if (
      mobility?.maxHikingMinutes &&
      (c.durationMinutes === null || c.durationMinutes > mobility.maxHikingMinutes)
    )
      return false;
    if (mobility?.hikingDifficulty) {
      const levels = ['easy', 'moderate', 'hard'];
      if (
        !c.hikingDifficulty ||
        levels.indexOf(c.hikingDifficulty) > levels.indexOf(mobility.hikingDifficulty)
      )
        return false;
    }
  }
  return true;
}
export function reserveCommitments(trip: Trip): Trip {
  if (!trip.input.fixedCommitments?.length) return trip;
  const next = structuredClone(trip);
  for (const c of trip.input.fixedCommitments) {
    const day = next.days[c.day - 1];
    if (!day || day.some((i) => i.id === c.id)) continue;
    next.days[c.day - 1] = day.filter(
      (i) => i.locked || !(i.time < c.endTime && (i.endTime || i.time) > c.startTime),
    );
    next.days[c.day - 1].push({
      id: c.id,
      title: c.title,
      time: c.startTime,
      endTime: c.endTime,
      description:
        'Your fixed commitment. Location, route, access and cost require your confirmation.',
      type: 'rest',
      effort: 'Fixed commitment',
      locked: true,
      fixed: true,
      alternate: false,
      verification: 'needs_confirmation',
      cost: null,
    });
  }
  return next;
}
export function finalConflicts(trip: Trip) {
  const conflicts: string[] = [];
  for (let day = 0; day < tripDays(trip.input); day++) {
    const items = [...(trip.days[day] || [])].sort((a, b) => a.time.localeCompare(b.time));
    for (let i = 1; i < items.length; i++)
      if ((items[i - 1].endTime || items[i - 1].time) > items[i].time)
        conflicts.push('Day ' + (day + 1) + ' contains overlapping locked or fixed items.');
  }
  const known = trip.days
    .flat()
    .filter((i) => typeof i.cost === 'number')
    .reduce((sum, i) => sum + i.cost!, 0);
  if (known > budgetTotal(trip.input))
    conflicts.push(
      'Known locked costs exceed the selected budget. Unlock an item or revise the budget.',
    );
  return [...new Set(conflicts)];
}
