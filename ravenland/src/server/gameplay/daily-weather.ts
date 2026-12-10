import { createHash } from 'node:crypto';
import type { Session } from '../../lib/types';
import { calendarPhase } from '../../lib/campaign-calendar';
import { dateKey, displayDate } from '../../lib/calendar';
import { advanceQuarter } from '../../lib/journey/clock';
import { WEATHER_SOURCE_SHA256 } from '../../lib/weather-hex-data';
import { currentWeather, environment, establishWeather, stable } from '../transitions/weather';

// Receipt-bound random stream, not a new weather model. Rejection sampling avoids
// modulo bias; retries after an atomic rollback use the same dice, even with a new request ID.
export function dailyWeatherDie(campaignId: string, day: string) {
    let counter = 0;
    return (sides: number) => {
        const limit = Math.floor(0x100000000 / sides) * sides;
        for (;;) {
            const n = createHash('sha256').update(JSON.stringify(['ravenland-weather-v2',campaignId,day,WEATHER_SOURCE_SHA256,counter++])).digest().readUInt32BE();
            if (n < limit) return n % sides + 1;
        }
    };
}
// Called ONLY by an existing transaction committing an elapsed authoritative clock.
// Work on a clone so a failed phase/table review cannot partially alter the caller's session.
export function establishElapsedWeather(id: string, before: Session, after: Session) {
    const elapsed = (after.calendarState?.elapsedQuarters ?? 0) - (before.calendarState?.elapsedQuarters ?? 0);
    if (elapsed <= 0) return;
    if (elapsed > 4000) throw Error('Review this calendar advance: more than 1000 days cannot be committed in one operation.');
    const moments: {date:string;quarter:Session['campaign']['quarter'];elapsed:number}[] = [];
    let moment = {date:before.campaign.date,quarter:before.campaign.quarter};
    for (let n=0;n<elapsed;n++) { moment=advanceQuarter(moment.date,moment.quarter,after.environment?.calendar); if(moment.quarter==='Morning') moments.push({...moment,elapsed:n+1}); }
    if (dateKey(moment.date,after.environment?.calendar)!==dateKey(after.campaign.date,after.environment?.calendar) || moment.quarter!==after.campaign.quarter)
        throw Error('Calendar elapsed quarters do not match the committed clock; no weather or time was saved.');
    if (!moments.length) {
        // A quarter-scoped override can reveal an already saved daily result.
        // The reviewed service cannot step the flower outside Morning.
        if (currentWeather(after)?.cadence === 'quarter' && after.environment?.hexFlower?.enabled) {
            const draft=structuredClone(after);
            establishWeather(draft,'quarter:'+stable(id+':'+String(after.calendarState?.elapsedQuarters)),dailyWeatherDie(id,dateKey(after.campaign.date,after.environment?.calendar)));
            after.environment=draft.environment;after.campaign.weather=draft.campaign.weather;after.journey=draft.journey;
        }
        return;
    }
    const draft = structuredClone(after), finalClock = {...draft.campaign};
    for (const morning of moments) {
        Object.assign(draft.campaign,{date:morning.date,quarter:morning.quarter});
        const day=dateKey(morning.date,draft.environment?.calendar), receipt='morning:'+stable(id+':'+day);
        const e=environment(draft);
        // Bootstrap only the explicit synthetic marker or an expired, explicitly
        // day/quarter-scoped manual result. Never infer permission from an unmarked legacy description.
        const prior=currentWeather(draft);
        const synthetic=draft.campaign.weather==='Clear — synthetic starting weather' && (!prior || prior.provenance==='legacy_manual');
        const limitedManual=prior?.provenance==='table_gm_manual' && prior.cadence!=='persistent';
        if (!e.hexFlower && (synthetic || limitedManual)) {
            const phase=calendarPhase(draft);
            if (!phase) throw Error('Daily weather requires a recognized calendar phase; the clock was not advanced.');
            e.hexFlower={version:'2.0',phase,x:0,y:0,day:1,temperatureMode:'seasonal',temperatureRoll:null,tempOverride:null,windOverride:null,wildEvent:null,lastNavigation:null,lastAdvancedDate:displayDate(before.campaign.date,e.calendar),enabled:true,modifiersApproved:false,bookTemperatureApproved:false,sourceHash:WEATHER_SOURCE_SHA256};
            e.audit.push({id:'bootstrap:'+receipt,actorId:'calendar-weather-service',reason:'Reviewed v2.0 center seed for the next Morning only. '+(synthetic ? 'Prior description '+JSON.stringify(before.campaign.weather)+' at '+before.campaign.date+' '+before.campaign.quarter+' was legacy synthetic prose, not a generated historical weather receipt.' : 'Expired '+prior!.cadence+' manual record '+prior!.id+' remains in weather history.')+' Seasonal house temperature; numeric house modifiers not approved.',at:new Date().toISOString()});
        }
        const result=establishWeather(draft,receipt,dailyWeatherDie(id,day));
        if (!result) throw Error('Daily weather could not be established; no clock change was saved. '+e.review);
        if (!e.audit.some(a=>a.id===receipt)) e.audit.push({id:receipt,actorId:'calendar-weather-service',reason:'Committed Morning '+morning.date+'; weather receipt '+result.id+'; elapsed quarter '+String((before.calendarState?.elapsedQuarters??0)+morning.elapsed)+'.',at:new Date().toISOString()});
    }
    Object.assign(draft.campaign,{date:finalClock.date,quarter:finalClock.quarter});
    after.environment=draft.environment;after.campaign.weather=draft.campaign.weather;after.journey=draft.journey;
}
