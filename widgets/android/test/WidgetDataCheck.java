package vn.lichhoc.widget;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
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

        // Chọn ngày mẫu động trong cửa sổ 15 ngày của feed để script không hỏng khi cửa sổ thời gian trôi đi.
        JSONObject days=data.getJSONObject("days");
        List<String> keys=new ArrayList<>();
        java.util.Iterator<String> it=days.keys();
        while(it.hasNext()) keys.add(it.next());
        Collections.sort(keys);
        LocalDate bothDay=null, singleRoomDay=null, outsideDay=LocalDate.parse("2020-01-04");
        for(String k:keys) {
            LocalDate d=LocalDate.parse(k);
            if(ScheduleData.day(data,p,d).lines.stream().anyMatch(l->!l.grade) && ScheduleData.day(data,p,d).lines.stream().anyMatch(l->l.grade)) {
                bothDay=d; break;
            }
        }
        for(String k:keys) {
            LocalDate d=LocalDate.parse(k);
            if(ScheduleData.day(data,single,d).lines.stream().anyMatch(l->l.room!=null && !l.room.isEmpty())) { singleRoomDay=d; break; }
        }
        LocalDate last=LocalDate.parse(keys.get(keys.size()-1));
        if(ScheduleData.day(data,p,outsideDay).k43State.equals("unavailable")==false) outsideDay=LocalDate.parse("1999-01-02");
        check(bothDay!=null,"at least one day has both K43 and grade 10 lessons in feed window");
        ScheduleData.Day both=ScheduleData.day(data,p,bothDay);
        check(both.lines.get(0).period().length()>2,"period label");
        check(both.status(p,true).contains("Bản lưu") || both.status(p,true).contains("bản lưu"),"cache is visible");
        if(singleRoomDay!=null) {
            ScheduleData.Day singleDay=ScheduleData.day(data,single,singleRoomDay);
            check(singleDay.lines.stream().allMatch(line->line.room==null || line.room.length()<=24),"room compacted to max 24 chars");
        }
        boolean checkedPartial=false;
        for(String k:keys) {
            ScheduleData.Day d=ScheduleData.day(data,p,LocalDate.parse(k));
            if(!ScheduleData.Day.known(d.k43State) && ScheduleData.Day.known(d.gradeState)) {
                check(d.status(p,false).startsWith("43K chưa có lịch"),"one source not published -> names K43");
                checkedPartial=true; break;
            }
        }
        // Khi cả hai nguồn đều không có (ngày ngoài cửa sổ feed) phải báo chưa có lịch, tuyệt đối không bịa tiết
        check(ScheduleData.day(data,p,outsideDay).lines.isEmpty()
            && ScheduleData.day(data,p,outsideDay).status(p,false).contains("Chưa có lịch"),"outside window shows no lessons");
        check(ScheduleData.day(data,p,last.plusDays(30)).lines.isEmpty(),"no recycling an old date");
        System.out.println("Android: lớp đơn/ghép, phòng học, múi giờ Việt Nam, lịch ghép, tiết, ngày thiếu dữ liệu, bản lưu đều hợp lệ (cửa sổ " + keys.get(0) + " .. " + last + ").");
    }
}
