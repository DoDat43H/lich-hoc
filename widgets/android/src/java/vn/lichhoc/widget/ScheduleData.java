package vn.lichhoc.widget;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

final class ScheduleData {
    static final String SITE = "https://dodat43h.github.io/lich-hoc/";
    static final String ENDPOINT = SITE + "data/widget-v1.json";
    static final ZoneId ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    static final String ONLY_K43 = "Chỉ xem Khóa 43";
    static final String[] K43 = {"43A", "43B", "43C", "43D", "43E", "43F", "43H", "43K", "43M", "K43VH", "HL.26-27"};
    static final String[] GRADE = {"10A10", "10A11", "10A12", "10A13", "10A14"};
    static final String[] DAYS = {"T2", "T3", "T4", "T5", "T6", "T7", "CN"};
    static final DateTimeFormatter SHORT_DATE = DateTimeFormatter.ofPattern("dd/MM", Locale.ROOT);

    static final class Pair {
        final String k43, grade;
        Pair(String k43, String grade) { this.k43 = k43; this.grade = grade; }
        boolean hasGrade() { return grade != null && !grade.isEmpty(); }
        String code() { return hasGrade() ? k43 + "+" + grade : k43; }
        String title() { return hasGrade() ? k43 + " + " + grade : k43; }
    }
    static Pair pair(String k43, String grade) {
        if (!Arrays.asList(K43).contains(k43)) return null;
        if (grade == null || grade.isEmpty() || ONLY_K43.equals(grade)) return new Pair(k43, null);
        return Arrays.asList(GRADE).contains(grade) ? new Pair(k43, grade) : null;
    }
    static Pair parsePair(String code) {
        if (code == null || code.length() > 40) return null;
        String trimmed = code.trim().toUpperCase(Locale.ROOT);
        if (trimmed.isEmpty()) return null;
        String[] parts = trimmed.split("\\s*[+|,]\\s*", -1);
        if (parts.length == 1) return Arrays.asList(K43).contains(parts[0]) ? new Pair(parts[0], null) : null;
        return parts.length == 2 && Arrays.asList(GRADE).contains(parts[1]) ? pair(parts[0], parts[1]) : null;
    }
    static LocalDate dayVN(Instant instant) { return instant.atZone(ZONE).toLocalDate(); }
    static String label(LocalDate date) { return DAYS[date.getDayOfWeek().getValue() - 1] + " · " + date.format(SHORT_DATE); }
    static JSONObject parseFeed(String data) throws JSONException {
        JSONObject root = new JSONObject(data);
        if (root.optInt("version") != 1 || root.optJSONObject("days") == null) throw new JSONException("Unknown timetable feed");
        try { LocalDate.parse(root.getString("date")); Instant.parse(root.getString("checkedAt")); }
        catch (RuntimeException invalid) { throw new JSONException("Invalid timetable timestamp"); }
        return root;
    }
    static final class Line {
        final String classCode, title, room;
        final boolean grade, off;
        final int shift, from, to;
        Line(String code, boolean grade, JSONObject lesson) {
            classCode = code; this.grade = grade;
            title = lesson.optString("title","").trim();
            String rawRoom = lesson.optString("room","").trim();
            room = rawRoom.length() > 24 ? rawRoom.substring(0, 24) : rawRoom;
            int p = lesson.optInt("from",0), q = lesson.optInt("to",p);
            from = p > 0 && p < 100 ? p : 0;
            to = from > 0 && q > from && q < 100 ? q : from;
            off = lesson.optBoolean("off", false);
            switch (lesson.optString("shift")) {
                case "morning": shift = 0; break;
                case "afternoon": shift = 1; break;
                case "evening": shift = 2; break;
                default: shift = 3;
            }
        }
        String period() {
            String first = new String[]{"S", "C", "T", ""}[shift];
            if (off) return "Nghỉ";
            String base = from == 0 ? first : (first.isEmpty() ? "" : first + " · ") + from + (to > from ? "–" + to : "");
            if (room.isEmpty()) return base;
            return base.isEmpty() ? room : base + " · " + room;
        }
    }
    static final class Day {
        String k43State = "unavailable", gradeState = "unavailable";
        final List<Line> lines = new ArrayList<>();
        static boolean known(String state) { return "fresh".equals(state) || "cached".equals(state); }
        String status(Pair pair, boolean fromDisk) {
            if (pair == null) return "Chưa chọn lớp";
            boolean ks = known(k43State);
            if (!pair.hasGrade()) {
                if (!ks) return pair.k43 + " chưa có lịch" + (fromDisk ? " · Bản lưu" : "");
                if (fromDisk || "cached".equals(k43State)) return "Đang xem bản lưu · Giờ VN";
                return "Chỉ xem Khóa 43 · Giờ VN";
            }
            boolean gs = known(gradeState);
            if (!ks && !gs) return "Chưa có lịch của cả hai lớp";
            if (!ks) return pair.k43 + " chưa có lịch" + (fromDisk || "cached".equals(gradeState) ? " · Bản lưu" : "");
            if (!gs) return pair.grade + " chưa có lịch" + (fromDisk || "cached".equals(k43State) ? " · Bản lưu" : "");
            if (fromDisk || "cached".equals(k43State) || "cached".equals(gradeState)) return "Đang xem bản lưu · Giờ VN";
            return "Theo giờ Việt Nam";
        }
        String empty(Pair pair) {
            if (pair == null) return "Mở ứng dụng và lưu lớp.";
            if (!pair.hasGrade()) {
                return known(k43State) ? "Không có tiết học trong lịch hôm nay." : "Chưa có dữ liệu cho ngày này.";
            }
            if (!known(k43State) && !known(gradeState)) return "Chưa có dữ liệu cho ngày này.";
            if (!known(k43State) || !known(gradeState)) return "Lớp đã có lịch không ghi tiết hôm nay.";
            return "Không có tiết học trong lịch hôm nay.";
        }
    }
    static Day day(JSONObject feed, Pair pair, LocalDate date) {
        Day view = new Day();
        if (feed == null || pair == null) return view;
        JSONObject calendar = feed.optJSONObject("days");
        JSONObject each = calendar == null ? null : calendar.optJSONObject(date.toString());
        if (each == null) return view;
        // A feed is a cached/stale snapshot when its build date (VN) differs from the
        // phone's current VN day — never merely because the selected page is Tomorrow.
        boolean staleFeed = !dayVN(Instant.now()).toString().equals(feed.optString("date"));
        view.k43State = add(view, each.optJSONObject("k43"), pair.k43, false, staleFeed);
        if (pair.hasGrade()) {
            view.gradeState = add(view, each.optJSONObject("grade10"), pair.grade, true, staleFeed);
        }
        view.lines.sort(Comparator.comparingInt((Line x) -> x.shift).thenComparing(x -> x.grade)
                .thenComparingInt(x -> x.from == 0 ? 100 : x.from));
        return view;
    }
    private static String add(Day view, JSONObject group, String code, boolean grade, boolean older) {
        JSONObject entry = group == null ? null : group.optJSONObject(code);
        if (entry == null) return "unavailable";
        String state = entry.optString("state", "unavailable");
        JSONArray items = entry.optJSONArray("lessons");
        if (!Day.known(state) || items == null) return "not-published".equals(state) ? state : "unavailable";
        for (int i = 0; i < Math.min(items.length(),30); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) continue;
            Line line = new Line(code,grade,item);
            if (!line.title.isEmpty()) view.lines.add(line);
        }
        return "fresh".equals(state) && older ? "cached" : state;
    }
}
