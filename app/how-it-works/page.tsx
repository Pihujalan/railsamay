export default function How() {
  return (
    <article className="prose-sm space-y-3 text-sm leading-6">
      <h1 className="text-xl font-bold">How RailSamay works</h1>
      <p><b>Data.</b> Today&apos;s timetables and real observed running times come from the RailRadar API (crowd-sourced GPS, not official Indian Railways data). NTES and IRCTC have no public API. Reasons for delays come only from station staff entries. Replays use real recorded runs; once a reviewer adds a delay, the replay is labelled a simulation on a real run.</p>
      <p><b>Expected times.</b> A late train never leaves before its scheduled time, and on each stretch it takes the real median running time from its recent runs (5% timetable slack if history is thin). The median is a typical time, not the fastest one seen, so the app never assumes a late train will claw back more than it usually does. A new report resets the chain from that station. Before any report, the estimate is the median of real past runs at your stop, with the usual range and the number of runs.</p>
      <p><b>Scope of the cascade.</b> Delays carry forward to the later stations of the same train, and through the rake link (12015 arriving late makes 12016 leave late). Conflicts between different trains sharing track or platforms are out of scope: that needs track data that is not public.</p>
      <p><b>Why late?</b> Each delay is split into parts that add up: left late from the origin, net change between two real reports (credited to the later station&apos;s reason, or &quot;cause not reported&quot; for the feed), and expected recovery after the last report. We never invent a reason.</p>
      <p><b>Permissions.</b> Real sign-in (Supabase Auth). The database itself (Row Level Security) refuses a station master writing a station they are not assigned to, a passenger writing any time, anyone changing their own role, and any edit or delete of a report: corrections are new rows, kept in the audit log.</p>
      <p><b>Accuracy.</b> Predictions are tested on held-out real runs against simply carrying the current delay forward, and the predicted time is kept when the real time arrives.</p>
    </article>
  );
}
