"use client";

import { useEffect, useState, type ComponentPropsWithRef } from "react";
import FullCalendar, { type DatesSetInfo, type EventInput } from "@fullcalendar/react";
import { seoulNow } from "../baseball/model";
import type { Holidays } from "./holidays";
import "@fullcalendar/react/skeleton.css";
import "@fullcalendar/react/themes/classic/theme.css";
import "@fullcalendar/react/themes/classic/palette.css";

type CalendarProps = Omit<ComponentPropsWithRef<typeof FullCalendar>,"events"> & {
  events?:EventInput[]; showHolidays:boolean;
};
const dateKey = (date:Date)=>date.toISOString().slice(0,10);
const empty: Holidays = {};

export function KoreanCalendar({events,showHolidays,datesSet,eventClick,...props}:CalendarProps) {
  const [range,setRange] = useState({start:"",end:"",year:"",view:""});
  const [loaded,setLoaded] = useState<Record<string,Holidays|null>>({});
  const firstYear = range.start.slice(0,4);
  const endInclusive = range.end ? dateKey(new Date(Date.parse(range.end)-1)) : "";
  const lastYear = endInclusive.slice(0,4);

  useEffect(()=>{
    if (!showHolidays || !firstYear) return;
    const controller = new AbortController();
    const years = Array.from({length:Number(lastYear)-Number(firstYear)+1},(_,i)=>String(Number(firstYear)+i));
    void Promise.all(years.map(async year=>{
      try {
        const response = await fetch("/api/holidays/"+year,{signal:controller.signal});
        if (response.ok) return [year,((await response.json()) as {holidays:Holidays}).holidays] as const;
      } catch {}
      return [year,null] as const;
    })).then(entries=>{
      if (!controller.signal.aborted) {
        setLoaded(prior=>({...prior,...Object.fromEntries(entries.map(([year,data])=>[year,data ?? prior[year] ?? null]))}));
      }
    });
    return ()=>controller.abort();
  },[showHolidays,firstYear,lastYear]);

  function onDates(info:DatesSetInfo) {
    const next = {start:dateKey(info.start),end:dateKey(info.end),year:dateKey(info.view.currentStart).slice(0,4),view:info.view.type};
    setRange(current=>current.start===next.start && current.end===next.end && current.view===next.view && current.year===next.year ? current : next);
    datesSet?.(info);
  }
  function namesFor(date:Date) {
    const day = dateKey(date);
    return showHolidays ? loaded[day.slice(0,4)]?.[day] : undefined;
  }
  function dayClass(date:Date,allowHoliday=true) {
    if (allowHoliday && namesFor(date)?.length) return "kr-calendar-holiday";
    if (date.getUTCDay()===0) return "kr-calendar-sunday";
    return date.getUTCDay()===6 ? "kr-calendar-saturday" : "";
  }
  function withHoliday(text:string,date:Date) {
    const names = namesFor(date);
    const title = names?.join(" · ");
    return title ? <><span>{text}</span><span className="kr-calendar-holiday-name" title={title}>{title}</span></> : true;
  }
  const list = range.view.startsWith("list");
  const visible = showHolidays
    ? Object.values(loaded).flatMap(year=>Object.entries(year ?? empty)).filter(([day])=>day>=range.start && day<range.end).sort(([a],[b])=>a.localeCompare(b))
    : [];
  const listHolidays:EventInput[] = list ? visible.map(([date,names])=>({
    id:"holiday:"+date,title:names.join(" · "),start:date,allDay:true,interactive:false,
    className:"kr-calendar-list-holiday",backgroundColor:"var(--kr-holiday)",extendedProps:{onharuHoliday:true},
  })) : [];

  return <div className="kr-calendar">
    <FullCalendar {...props}
      // Seoul wall-clock dates are already converted by the app. Keep the same day in all browsers.
      timeZone="UTC" now={()=>seoulNow(new Date())} datesSet={onDates}
      events={listHolidays.length ? [...(events ?? []),...listHolidays] : events}
      eventClick={info=>{if (!info.event.extendedProps.onharuHoliday) eventClick?.(info);}}
      dayCellTopInnerClass={info=>dayClass(info.date)}
      dayCellTopContent={info=>withHoliday(info.text,info.date)}
      dayHeaderInnerClass={info=>dayClass(info.date,info.view.type.startsWith("timeGrid"))}
      dayHeaderContent={info=>info.view.type.startsWith("timeGrid") ? withHoliday(info.text,info.date) : true}
      listDayHeaderInnerClass={info=>dayClass(info.date)}
    />
    {!list && visible.length>0 && <ul className="sr-only" aria-label="표시 기간의 대한민국 공휴일">
      {visible.map(([date,names])=><li key={date}><time dateTime={date}>{date}</time> {names.join(" · ")}</li>)}
    </ul>}
    {showHolidays && loaded[range.year]===null && <p className="muted">{range.year}년 공휴일 자료를 불러올 수 없습니다.</p>}
  </div>;
}
