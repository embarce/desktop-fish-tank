import { describe, expect, it } from 'vitest';
import {
  BEG_BUDGET, BOLDNESS_MIN, CURIOUS, DART, ESCORT, EVAL_RADIUS, FED_BEG, FED_CAP, FED_LOOKUP, FED_QUESTION,
  GATHER_RADIUS, GREET, LAMP, MAX_CURIOUS, MAX_CURIOUS_DEEP, NIGHT_STARTLE, REUNION_GAP, RAPPORT,
  fedLevel, lampForFocus, phaseParams, pointerBand, rapportTier, weatherParams,
} from '../src/app/domain/interaction';

describe('interaction: pointer bands and budgets', () => {
  it('classifies pointer speed at the documented thresholds', () => {
    expect(pointerBand(0)).toBe('rest');
    expect(pointerBand(19.99)).toBe('rest');
    expect(pointerBand(20)).toBe('wander');
    expect(pointerBand(59.99)).toBe('wander');
    expect(pointerBand(60)).toBe('escort');
    expect(pointerBand(149.99)).toBe('escort');
    expect(pointerBand(150)).toBe('wander');
    expect(pointerBand(220)).toBe('wander');
    expect(pointerBand(220.01)).toBe('dart');
    expect(pointerBand(Number.NaN)).toBe('rest');
    expect(pointerBand(Number.POSITIVE_INFINITY)).toBe('dart');
  });

  it('holds the documented radii, caps and hold times', () => {
    expect(EVAL_RADIUS).toBe(90);
    expect(GATHER_RADIUS).toBe(70);
    expect(MAX_CURIOUS).toBe(3);
    expect(MAX_CURIOUS_DEEP).toBe(2);
    expect(CURIOUS.holdStart).toBe(12);
    expect(CURIOUS.holdLimit).toBe(20);
    expect(CURIOUS.holdBeforeApproach).toBeCloseTo(0.4, 5);
    expect(ESCORT.hold).toBeCloseTo(0.6, 5);
    expect(ESCORT.travel).toBe(50);
    expect(DART.cooldown).toBeCloseTo(2.5, 5);
    expect(DART.window).toBe(4);
    expect(DART.hits).toBe(3);
    expect(DART.annoyHold).toBe(8);
    expect(GREET.cooldown).toBe(6);
    expect(GREET.annoyWindow).toBe(12);
    expect(GREET.annoyHits).toBe(3);
    expect(NIGHT_STARTLE).toBeCloseTo(0.6, 5);
    expect(REUNION_GAP).toBe(30 * 60);
    expect(BOLDNESS_MIN).toBeGreaterThan(0);
    expect(BOLDNESS_MIN).toBeLessThan(1);
    expect(LAMP.x).toBeGreaterThan(0);
    expect(LAMP.x).toBeLessThan(320);
    expect(LAMP.y).toBeGreaterThan(61);
    expect(LAMP.y).toBeLessThan(140);
  });
});

describe('interaction: phase and weather parameter tables', () => {
  it('gives each day period its baseline bias', () => {
    expect(phaseParams('day')).toEqual({ heightBias: 0, reefWeight: 0, lightWeight: 0 });
    expect(phaseParams('dawn').heightBias).toBeLessThanOrEqual(-8);
    expect(phaseParams('dusk').reefWeight).toBeGreaterThan(0);
    expect(phaseParams('evening').lightWeight).toBeGreaterThan(0);
    expect(phaseParams('night').lightWeight).toBeGreaterThan(0);
    expect(phaseParams('deepNight').lightWeight).toBeGreaterThan(0);
    // Time of day never touches vertical bias outside dawn.
    for (const period of ['day', 'dusk', 'evening', 'night', 'deepNight'] as const) expect(phaseParams(period).heightBias).toBe(0);
  });

  it('never drives behaviour for unknown or zero-intensity weather', () => {
    const unknown = weatherParams('unknown', 1, true, false);
    expect(unknown.active).toBe(false);
    expect(unknown.amplitude).toBe(0);
    expect(unknown.lift).toBe(0);
    expect(unknown.rainPeckFish).toBe(0);
    expect(unknown.fogCreep).toBe(0);
    expect(unknown.snowSink).toBe(0);
    expect(unknown.windDrift).toBe(0);
    expect(unknown.stormDive).toBe(0);
    expect(weatherParams('rain', 0).active).toBe(false);
    expect(weatherParams('clear', Number.NaN).active).toBe(false);
  });

  it('maps each weather kind to its behaviour amplitudes and halves them in deep night', () => {
    const clear = weatherParams('clear', 1, true, false);
    expect(clear.active).toBe(true);
    expect(clear.lift).toBeLessThan(0);
    expect(weatherParams('clear', 1, false, false).lift).toBeGreaterThan(clear.lift!); // softer lift at night

    const rain = weatherParams('rain', 1, true, false);
    expect(rain.active).toBe(true);
    expect(rain.rainPeckFish).toBe(2);
    expect(rain.rainPeckInterval).toEqual([6, 10]);
    const rainDeep = weatherParams('rain', 1, false, true);
    expect(rainDeep.amplitude).toBeCloseTo(rain.amplitude / 2, 5);
    expect(rainDeep.rainPeckFish).toBe(1);

    expect(weatherParams('cloudy', 1).active).toBe(true);
    expect(weatherParams('fog', 1).fogCreep).toBeGreaterThan(0);
    expect(weatherParams('snow', 1).snowSink).toBe(8);
    expect(weatherParams('snow', 1).snowSlow).toBeCloseTo(0.85, 5);
    expect(weatherParams('wind', 1).windDrift).toBe(14);
    const storm = weatherParams('storm', 1, true, false);
    expect(storm.stormDive).toBe(26);
    expect(weatherParams('storm', 1, false, true).stormDive).toBeCloseTo(storm.stormDive / 2, 5);
    expect(weatherParams('rain', 5).amplitude).toBe(1); // clamped
    expect(weatherParams('rain', -1).active).toBe(false);
  });
});

describe('interaction: rapport bands and feeding clock', () => {
  it('maps rapport values to the four tiers at the documented thresholds', () => {
    expect(RAPPORT.oldFriendAt).toBe(75);
    expect(rapportTier(-5)).toBe('stranger');
    expect(rapportTier(Number.NaN)).toBe('stranger');
    expect(rapportTier(0)).toBe('stranger');
    expect(rapportTier(19)).toBe('stranger');
    expect(rapportTier(20)).toBe('familiar');
    expect(rapportTier(44)).toBe('familiar');
    expect(rapportTier(45)).toBe('regular');
    expect(rapportTier(74)).toBe('regular');
    expect(rapportTier(75)).toBe('oldFriend');
    expect(rapportTier(100)).toBe('oldFriend');
    expect(rapportTier(180)).toBe('oldFriend');
  });

  it('maps visible seconds since the last eaten pellet to the four feeding levels', () => {
    expect([FED_LOOKUP, FED_QUESTION, FED_BEG, FED_CAP]).toEqual([1200, 2700, 6000, 21600]);
    expect(fedLevel(-1)).toBe(0);
    expect(fedLevel(Number.NaN)).toBe(0);
    expect(fedLevel(0)).toBe(0);
    expect(fedLevel(1199)).toBe(0);
    expect(fedLevel(1200)).toBe(1);
    expect(fedLevel(2699)).toBe(1);
    expect(fedLevel(2700)).toBe(2);
    expect(fedLevel(5999)).toBe(2);
    expect(fedLevel(6000)).toBe(3);
    expect(fedLevel(21600)).toBe(3);
    expect(fedLevel(999999)).toBe(3);
  });

  it('keeps the feeding performance budget conservative', () => {
    expect(BEG_BUDGET.lookupEvery).toBe(180);
    expect(BEG_BUDGET.begEvery).toBe(300);
    expect(BEG_BUDGET.begEveryDeep).toBe(600);
    expect(BEG_BUDGET.maxFish[1]).toBe(0);
    expect(BEG_BUDGET.maxFish[2]).toBe(3);
    expect(BEG_BUDGET.maxFish[3]).toBe(4);
    expect(BEG_BUDGET.maxBegSeconds).toBe(5);
    expect(BEG_BUDGET.maxBegSecondsPer10Min).toBe(15);
  });
});


describe('interaction: focus lamp tiers', () => {
  it('lays three brighter tiers over the night base and the brightest boost after the golden pellet', () => {
    expect(lampForFocus(0, 0.5, 0)).toBe(0);          // lamp disabled stays dark
    expect(lampForFocus(0, null, 30)).toBe(0);
    expect(lampForFocus(1, null, 0)).toBe(1);         // no focus: just the night base
    expect(lampForFocus(1, 0.1, 0)).toBeCloseTo(1.33, 5);
    expect(lampForFocus(1, 0.5, 0)).toBeCloseTo(1.67, 5);
    expect(lampForFocus(1, 0.9, 0)).toBe(2);
    expect(lampForFocus(1, 2, 0)).toBe(2);            // clamped ratio
    expect(lampForFocus(0.7, 0.5, 0)).toBeCloseTo(0.7 * 1.67, 3);
    expect(lampForFocus(1, null, 10)).toBe(2);        // boost lights the lamp at its brightest
    expect(lampForFocus(1, 0.1, 10)).toBe(2);
    expect(lampForFocus(1, Number.NaN, 0)).toBe(1);
  });
});
