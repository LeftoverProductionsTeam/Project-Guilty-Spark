import { describe, expect, it } from 'vitest';
import { canHandoff, listingExpired, nativeMissionSourceKind, nativeRegionalTransportIssue, regionalMissionRouteIssue, nativeTransportSourceKind, nativeTransportRecordingIssue, nativeTransportRouteIssue, relocateRuntimeRegistration } from './runtimeWorkbench';
import type { CommunityJoinAssessment, CommunityListingView } from './runtimeWorkbench';

const view: CommunityListingView = {
  listing: {
    provider: 'synthetic',
    fetchedAtUnix: 100,
    expiresAtUnix: 130,
    servers: [],
    rejectedRows: 0,
    diagnostics: [],
  },
  stale: false,
  refreshAfterUnix: 130,
  fetching: false,
  error: null,
};
const assessment: CommunityJoinAssessment = {
  readiness: 'readyForRuntimeCheck',
  runtimeId: 'openCe',
  registrationId: 'synthetic',
  issues: [],
  limitations: ['No game connection was tested'],
  connectionOutcome: 'unobserved',
  preflightId: 'synthetic',
  executableSha256: 'a'.repeat(64),
  expiresAtUnix: 130,
};
describe('community invitation freshness', () => {
  it('requires a current listing and native eligibility together', () => {
    expect(canHandoff(assessment, view, 129999)).toBe(true);
    expect(canHandoff({ ...assessment, readiness: 'blocked' }, view, 129999)).toBe(false);
    expect(canHandoff(null, view, 129999)).toBe(false);
    expect(canHandoff(assessment, null, 129999)).toBe(false);
    expect(canHandoff({ ...assessment, preflightId: null }, view, 129999)).toBe(false);
  });
  it('expires at the exact boundary and refuses a stale fallback after refresh failure', () => {
    expect(listingExpired(view, 130000)).toBe(true);
    expect(canHandoff(assessment, view, 130000)).toBe(false);
    expect(canHandoff(assessment, { ...view, stale: true, error: 'Provider unavailable' }, 120000)).toBe(
      false,
    );
  });
});


describe('runtime folder relocation',()=>{
 const installed={id:'owned',runtimeId:'openCe' as const,root:'D:/Old/OpenCE',executable:'D:/Old/OpenCE/halo.exe',dataRoot:'D:/Old/OpenCE/data',version:'335',networkVersion:null};
 it('moves internal executable and map paths together without changing protocol declarations',()=>{
  const moved=relocateRuntimeRegistration(installed,'D:/Runtimes/OpenCE');expect(moved).toEqual({...installed,root:'D:/Runtimes/OpenCE',executable:'D:/Runtimes/OpenCE/halo.exe',dataRoot:'D:/Runtimes/OpenCE/data'});expect(installed.root).toBe('D:/Old/OpenCE');
 });
 it('preserves separately selected data and rejects sibling-prefix ownership',()=>{
  expect(relocateRuntimeRegistration({...installed,dataRoot:'D:/Old/OpenCE-other/maps'},'E:/Games/OpenCE').dataRoot).toBe('D:/Old/OpenCE-other/maps');
  expect(relocateRuntimeRegistration({...installed,root:'d:/old/OPENCE/',dataRoot:'D:/OLD/opence/maps'},'E:/New').dataRoot).toBe('E:/New/maps');
 });
 it('fills the correct Custom Edition executable for a fresh folder choice',()=>{
  expect(relocateRuntimeRegistration({...installed,runtimeId:'haloCustomEdition',root:'',executable:'',dataRoot:null},'D:/Runtimes/Halo Custom Edition')).toEqual({...installed,runtimeId:'haloCustomEdition',root:'D:/Runtimes/Halo Custom Edition',executable:'D:/Runtimes/Halo Custom Edition/haloce.exe',dataRoot:'D:/Runtimes/Halo Custom Edition'});
 });
});

it('labels installed OpenH1 and Faber separately without changing their validated adapter identity',async()=>{
 const {runtimeProfileName,runtimeProfileLabel}=await import('./runtimeWorkbench');
 const profile={id:'engine-openh1-build-1845',runtimeId:'openCe' as const,root:'C:/Owned/engines/openh1',executable:'C:/Owned/engines/openh1/halo.exe',dataRoot:'C:/Owned/Maps',version:'build-1845',networkVersion:null};
 expect(runtimeProfileName(profile)).toBe('OpenH1');expect(runtimeProfileLabel(profile)).toBe('OpenH1 · openh1');
 expect(runtimeProfileName({...profile,id:'engine-faber-v2.3.4',root:'C:/Owned/Faber',version:'v2.3.4'})).toBe('Faber');
 expect(profile.runtimeId).toBe('openCe');
});

describe('native Extraction route review', () => {
  const route = (name: string, ...arrivalVolumes: string[]) => ({
    name, points: 2, commands: 2, finalPosition: [1, 2, 3] as [number, number, number],
    arrivalVolumes, issue: null,
  });
  const legacy = {
    faction: 'unsc' as const,
    hub: 'extraction_return',
    field: 'extraction_zone',
    outbound: 'field',
    inbound: 'loaded',
    returnAfterInsertion: true,
    emptyInbound: 'empty',
  };

  it('admits only the private MCC13 faction hubs and requires recorded transfers', () => {
    const hubs = ['extraction_unsc_hub', 'extraction_covenant_hub'];
    expect(nativeTransportSourceKind('gbx-custom', 0, [])).toBe('solo');
    expect(nativeTransportSourceKind('mcc-cea', 1, hubs)).toBe('regional');
    expect(nativeTransportSourceKind('mcc-cea', 1, hubs.slice(0, 1))).toBeNull();
    expect(nativeTransportSourceKind('mcc-cea', 1, [...hubs, hubs[0]])).toBeNull();
    expect(nativeTransportSourceKind('mcc-cea', 0, hubs)).toBeNull();
    expect(nativeMissionSourceKind('mcc-cea', 0, [])).toBe('solo');
    expect(nativeMissionSourceKind('mcc-cea', 1, hubs)).toBe('regional');
    expect(nativeMissionSourceKind('mcc-cea', 1, [...hubs, hubs[0]])).toBeNull();
    expect(nativeMissionSourceKind('gbx-custom', 1, hubs)).toBeNull();

    const options = {
      ...legacy, pilot: 'pilot', pilotSeat: 'P-driver', hub: 'pelican_return', field: 'extraction_pelican_zone', hoverFieldTransfer: true,
      recordings: { outbound: { landing: 'field' }, inbound: { landing: 'occupied_return' }, emptyInbound: { landing: 'empty_return' } },
    };
    expect(nativeRegionalTransportIssue(options)).toBeNull();
    expect(nativeRegionalTransportIssue({ ...options, faction: 'covenant' })).toContain('spirit');
    expect(nativeRegionalTransportIssue({ ...options, recordings: { outbound: options.recordings.outbound } })).toContain('recorded');
  });

  it('checks embedded recording identity and the native pad for a mixed flight', () => {
    const options = {
      ...legacy, createPilot: true, holdParkedPilot: true, pilot: 'pilot', pilotSeat: 'P-driver',
      recordings: { outbound: { landing: 'land', hover: 'approach' } },
    };
    const recordings = ['land', 'approach'].map(name => ({ name, version: 4, ticks: 60 }));
    const routes = [route('loaded', 'extraction_return'), route('empty', 'extraction_return')];
    const volumes = ['extraction_return', 'extraction_zone'];
    expect(nativeTransportRecordingIssue(options, recordings)).toBeNull();
    expect(nativeTransportRecordingIssue(options, recordings.slice(0, 1))).toContain('approach');
    const hover = {...options, hoverFieldTransfer:true, returnAfterInsertion:true};
    expect(nativeTransportRecordingIssue(hover, recordings)).toBeNull();
    const aiRecall={...hover,recall:'field_ai'};
    const fieldRoute=route('field_ai','extraction_zone');
    expect(nativeTransportRecordingIssue(aiRecall, recordings)).toBeNull();
    expect(nativeTransportRouteIssue(aiRecall, volumes, [...routes,fieldRoute])).toContain('with Wait');
    expect(nativeTransportRouteIssue(aiRecall, volumes, [...routes,{...fieldRoute,waitsAtEnd:true}])).toBeNull();
    expect(nativeTransportRecordingIssue({...hover, recall:'field_ai', recordings:{
      ...hover.recordings, recall:{landing:'land'},
    }}, recordings)).toBeNull();
    expect(nativeTransportRecordingIssue(options, [...recordings, {...recordings[0], name: 'LAND'}])).toContain('unique');
    expect(nativeTransportRouteIssue(options, volumes, routes)).toBeNull();
    expect(nativeTransportRouteIssue({...options, field: 'other'}, volumes, routes)).toContain('extraction_zone');
  });

  it('keeps shared runtime areas for legacy transports', () => {
    const volumes = ['extraction_return', 'extraction_zone'];
    const routes = [route('field', 'extraction_zone'), route('loaded', 'extraction_return'), route('empty', 'extraction_return')];
    expect(nativeTransportRouteIssue(legacy, volumes, routes)).toBeNull();
  });

  it('rejects ambiguous flight commands and landing areas when relinking a mission', () => {
    const volumes=['extraction_zone','extraction_return'];
    const routes=[route('field',volumes[0]),route('loaded',volumes[1]),route('empty',volumes[1])];
    expect(nativeTransportRouteIssue(legacy,volumes,[...routes,route('FIELD',volumes[0])])).toContain('unique');
    const duplicates=[...volumes,'Extraction_Zone'];
    expect(nativeTransportRouteIssue(legacy,duplicates,routes)).toContain('unique');
    expect(nativeTransportRouteIssue({...legacy,recordings:{outbound:{landing:'land'}}},duplicates,routes)).toContain('extraction_zone');
  });

  it('validates a separate recall against the field pad', () => {
    const opts = {...legacy, recall: 'pickup'};
    const volumes = ['extraction_return', 'extraction_zone'];
    const routes = [route('field', 'extraction_zone'), route('loaded', 'extraction_return'), route('empty', 'extraction_return')];
    expect(nativeTransportRouteIssue(opts, volumes, routes)).toContain('extraction_zone');
    expect(nativeTransportRouteIssue(opts, volumes, [...routes, route('pickup', 'extraction_return')])).toContain('not verified inside pad extraction_zone');
    expect(nativeTransportRouteIssue(opts, volumes, [...routes, route('pickup', 'extraction_zone')])).toBeNull();
  });
  it.each([
    ['unsc', 'pelican'],
    ['covenant', 'spirit'],
  ] as const)('binds both return routes to the native %s pad', (faction, aircraft) => {
    const hub = aircraft + '_return';
    const field = 'extraction_' + aircraft + '_zone';
    const volumes = ['extraction_return', hub, field];
    const routes = [route('field', field), route('loaded', hub), route('empty', hub)];
    const options = { ...legacy, faction, hub, field };
    expect(nativeTransportRouteIssue(options, volumes, routes)).toBeNull();
    expect(nativeTransportRouteIssue({ ...options, hub: 'extraction_return' }, volumes, routes)).toContain('Select ' + hub);
    expect(nativeTransportRouteIssue(options, volumes, [...routes.slice(0, 2), route('empty', 'extraction_return')])).toContain('not verified inside pad ' + hub);
    expect(nativeTransportRouteIssue(options, volumes, [routes[0], route('loaded', hub, field), routes[2]])).toContain('outside ' + field);
  });
});

it('requires both native faction routes and accepts an airlift without ground evacuation controls', () => {
  const controls=['extraction_unsc_deploy','extraction_covenant_deploy','extraction_pelican_activate','extraction_spirit_activate']
    .map(name=>({name,class:'ctrl'}));
  const pads=['pelican_return','spirit_return','extraction_pelican_zone','extraction_spirit_zone'];
  expect(regionalMissionRouteIssue(pads,controls)).toBeNull();
  expect(regionalMissionRouteIssue(pads.slice(1),controls)).toMatch(/return pads/);
  expect(regionalMissionRouteIssue(pads,[...controls,controls[2]])).toMatch(/pickup controls/);
  const ground=['extraction_unsc_ground_call','extraction_cov_ground_call'].map(name=>({name,class:'ctrl'}));
  expect(regionalMissionRouteIssue(['extraction_unsc_ground_zone','extraction_cov_ground_zone'],[...controls.slice(0,2),...ground])).toBeNull();
});
