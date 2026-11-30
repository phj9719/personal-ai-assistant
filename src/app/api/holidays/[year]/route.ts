import { holidaysFor, holidayYearPattern } from "@/features/calendar/holidays";

export async function GET(_request:Request,{params}:{params:Promise<{year:string}>}) {
  const {year} = await params;
  if (!holidayYearPattern.test(year)) return Response.json({holidays:null},{status:400});
  const holidays = await holidaysFor(year);
  return Response.json({holidays},{
    status:holidays ? 200 : 404,
    headers:{"Cache-Control":holidays ? "public, max-age=300" : "no-store"},
  });
}
