package vn.lichhoc.widget;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.time.Instant;
import java.time.LocalDate;
import org.json.JSONObject;

public final class WidgetDataCheck {
    private static void check(boolean pass,String summary) {
        if(!pass) throw new AssertionError(summary);
    }
    public static void main(String[] args) throws Exception {
        JSONObject data=ScheduleData.parseFeed(new String(Files.readAllBytes(Paths.get(args[0])),StandardCharsets.UTF_8));
        ScheduleData.Pair p=ScheduleData.parsePair("43K + 10A10");
        check(p!=null && p.code().equals("43K+10A10") && p.hasGrade(),"pair validation");
        ScheduleData.Pair single=ScheduleData.parsePair("43H");
        check(single!=null && single.code().equals("43H") && !single.hasGrade(),"single K43 validation");
        check(ScheduleData.parsePair("43K+10A9")==null,"outside Grade 10 scope");
        check(ScheduleData.parsePair("43K+10A15")==null,"outside Grade 10 scope");
        check(ScheduleData.parsePair("10A10")==null,"Grade 10 alone invalid");
        check(ScheduleData.parsePair("43Z")==null,"invalid K43 class");
        check(ScheduleData.dayVN(Instant.parse("2026-12-27T16:59:59Z")).equals(LocalDate.parse("2026-12-27")),"Vietnam before midnight");
        check(ScheduleData.dayVN(Instant.parse("2026-12-27T17:00:00Z")).equals(LocalDate.parse("2026-12-28")),"Vietnam midnight");
        ScheduleData.Day monday=ScheduleData.day(data,p,LocalDate.parse("2026-12-28"));
        check(monday.lines.stream().anyMatch(line->line.title.equals("Kỹ năng giao tiếp")&&!line.grade),"K43 lesson");
        check(monday.lines.stream().anyMatch(line->line.title.equals("Toán")&&line.grade),"Grade 10 lesson");
        check(monday.lines.get(0).period().startsWith("S ·"),"period label");
        ScheduleData.Day monday43H=ScheduleData.day(data,single,LocalDate.parse("2026-12-28"));
        check(monday43H.lines.stream().anyMatch(line->line.period().contains("P.05")),"room compacted to P.05");
        check(monday.status(p,true).contains("bản lưu"),"cache is visible");
        ScheduleData.Day saturday=ScheduleData.day(data,p,LocalDate.parse("2026-12-26"));
        check(saturday.status(p,false).startsWith("43K chưa có lịch"),"one source not published");
        check(ScheduleData.day(data,p,LocalDate.parse("2027-05-01")).lines.isEmpty(),"no recycling an old date");
        System.out.println("Android: lớp đơn/ghép, phòng học, múi giờ Việt Nam, lịch ghép, tiết, ngày thiếu dữ liệu, bản lưu đều hợp lệ.");
    }
}
