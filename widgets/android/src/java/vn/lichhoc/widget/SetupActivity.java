package vn.lichhoc.widget;

import android.app.Activity;
import android.app.AlertDialog;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.WindowInsets;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import android.widget.Toast;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

public final class SetupActivity extends Activity {
    private static final int INK=Color.rgb(24,56,40), GREEN=Color.rgb(33,94,64), MUTED=Color.rgb(76,102,86);
    private Spinner k43, grade, dayModeSpinner;
    private TextView state, previewText;
    private Button add;
    private static final String[] DAY_MODES = {"Hôm nay", "Ngày mai"};

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        build();
        restore();
        syncNow(false);
        consider(getIntent());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        consider(intent);
    }

    private int dp(int size) { return Math.round(getResources().getDisplayMetrics().density * size); }
    private GradientDrawable surface(int color, int radius) {
        GradientDrawable bg=new GradientDrawable(); bg.setColor(color); bg.setCornerRadius(dp(radius)); return bg;
    }
    private TextView text(String s,int sp,int color,boolean bold) {
        TextView view=new TextView(this); view.setText(s); view.setTextSize(sp); view.setTextColor(color);
        if (bold) view.setTypeface(Typeface.DEFAULT,Typeface.BOLD);
        return view;
    }
    private void block(LinearLayout spot,View view,int height,int top) {
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,height>=0?dp(height):height); p.topMargin=dp(top); spot.addView(view,p);
    }
    private Button button(String label,boolean accent) {
        Button b=new Button(this); b.setAllCaps(false); b.setText(label); b.setTextSize(15);
        b.setTextColor(accent?Color.WHITE:GREEN); b.setBackgroundTintList(ColorStateList.valueOf(accent?GREEN:Color.rgb(232,240,226))); return b;
    }
    private Spinner selector(LinearLayout body,String label,List<String> entries,int tint) {
        TextView name=text(label,14,INK,true); block(body,name,-2,15);
        Spinner out=new Spinner(this,Spinner.MODE_DROPDOWN); out.setId(View.generateViewId()); name.setLabelFor(out.getId());
        ArrayAdapter<String> adapter=new ArrayAdapter<>(this,android.R.layout.simple_spinner_item,entries);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        out.setAdapter(adapter); out.setPadding(dp(12),0,dp(3),0); out.setBackgroundTintList(ColorStateList.valueOf(tint));
        out.setContentDescription(label); block(body,out,50,3); return out;
    }

    private void build() {
        ScrollView scroll=new ScrollView(this); scroll.setFillViewport(true);
        LinearLayout page=new LinearLayout(this); page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(22),dp(22),dp(22),dp(24));
        scroll.addView(page,new ScrollView.LayoutParams(-1,-2));
        if (android.os.Build.VERSION.SDK_INT>=30) scroll.setOnApplyWindowInsetsListener((view,insets)->{
            android.graphics.Insets safe=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            page.setPadding(dp(22)+safe.left,dp(22)+safe.top,dp(22)+safe.right,dp(24)+safe.bottom);
            return insets;
        });
        setContentView(scroll);

        LinearLayout hero=new LinearLayout(this); hero.setOrientation(LinearLayout.VERTICAL);
        hero.setPadding(dp(18),dp(17),dp(18),dp(19)); hero.setBackground(surface(INK,20));
        block(hero,text("KHÓA 43  /  KHỐI 10",12,Color.rgb(214,236,171),true),-2,0);
        block(hero,text("Lịch học hôm nay",25,Color.WHITE,true),-2,7);
        block(hero,text("Kéo thẻ lên/xuống đổi Hôm nay ↔ Ngày mai · Tự cập nhật theo giờ Việt Nam",13,Color.rgb(211,231,219),false),-2,7);
        block(page,hero,-2,0);

        LinearLayout body=new LinearLayout(this); body.setOrientation(LinearLayout.VERTICAL);
        body.setPadding(dp(15),dp(13),dp(15),dp(15)); body.setBackground(surface(Color.WHITE,17));
        block(page,body,-2,14);
        block(body,text("Thiết lập lớp của bạn",18,INK,true),-2,0);

        List<String> k43Entries=new ArrayList<>();
        k43Entries.add("Chọn lớp");
        k43Entries.addAll(Arrays.asList(ScheduleData.K43));
        k43=selector(body,"Lớp Khóa 43 · Nông Lâm",k43Entries,Color.rgb(88,130,99));

        List<String> gradeEntries=new ArrayList<>();
        gradeEntries.add("Chọn lớp");
        gradeEntries.add(ScheduleData.ONLY_K43);
        gradeEntries.addAll(Arrays.asList(ScheduleData.GRADE));
        grade=selector(body,"Lớp Khối 10 · VietSchool",gradeEntries,Color.rgb(64,120,144));

        dayModeSpinner=selector(body,"Trang đầu tiên của widget",Arrays.asList(DAY_MODES),Color.rgb(38,91,60));
        dayModeSpinner.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(android.widget.AdapterView<?> parent, View view, int position, long id) { renderPreview(); }
            @Override public void onNothingSelected(android.widget.AdapterView<?> parent) {}
        });

        state=text("Bạn chưa lưu lớp.",12,MUTED,false);
        state.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        block(body,state,-2,9);

        previewText=text("",12,INK,false);
        previewText.setPadding(dp(11),dp(9),dp(11),dp(9));
        previewText.setBackground(surface(Color.rgb(239,245,236),10));
        previewText.setVisibility(View.GONE);
        block(body,previewText,-2,8);

        Button save=button("Lưu thiết lập",true);
        save.setOnClickListener(v->{
            ScheduleData.Pair chosen=readForm();
            if(chosen==null) toast("Chọn lớp Khóa 43 và chọn lớp Khối 10 (hoặc chọn Chỉ xem Khóa 43).");
            else if(save(chosen)) toast("Đã lưu " + chosen.title());
        });
        block(body,save,51,10);

        Button paste=button("Nhập mã từ trang web",false); paste.setOnClickListener(v->paste()); block(body,paste,48,4);

        add=button("Thêm vào màn hình chính",true); add.setOnClickListener(v->pin()); block(page,add,52,13);
        block(page,text("Hoặc nhấn giữ khoảng trống màn hình chính → Tiện ích (Widget) → Lịch học hôm nay. Trên máy Xiaomi/HyperOS, kéo xuống mục 'Tiện ích Android'.\nWidget có 2 thẻ Hôm nay và Ngày mai: kéo (vuốt) thẻ lên hoặc xuống để lật qua trang, hoặc bấm ‹ xem Hôm nay, › xem Ngày mai. Chạm vào thẻ đang hiện sẽ mở lịch đúng ngày đó trên web.",12,MUTED,false),-2,8);

        Button online=button("Xem toàn bộ lịch học ↗",false);
        online.setOnClickListener(v->{
            ScheduleData.Pair pair=WidgetStore.pair(this);
            String suffix = "tomorrow".equals(WidgetStore.dayMode(this)) ? "&day=tomorrow" : "";
            try {startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(ScheduleData.SITE+(pair==null?"":"#widget="+pair.code()+suffix))));}
            catch(ActivityNotFoundException unavailable) {toast("Không tìm thấy trình duyệt trên thiết bị.");}
        });
        block(page,online,49,10);
        block(page,text("Lựa chọn lớp chỉ lưu trên điện thoại của bạn, không gửi lên máy chủ.",12,MUTED,false),-2,8);
    }

    private ScheduleData.Pair readForm() {
        String k = (String)k43.getSelectedItem();
        String g = (String)grade.getSelectedItem();
        if ("Chọn lớp".equals(k) || "Chọn lớp".equals(g)) return null;
        return ScheduleData.pair(k, g);
    }

    private void toast(String s) { Toast.makeText(this,s,Toast.LENGTH_LONG).show(); }

    private String selectedDayMode() {
        return dayModeSpinner != null && dayModeSpinner.getSelectedItemPosition() == 1 ? "tomorrow" : "today";
    }

    private void restore() {
        ScheduleData.Pair pair=WidgetStore.pair(this);
        if(pair!=null) {
            k43.setSelection(Arrays.asList(ScheduleData.K43).indexOf(pair.k43)+1);
            if (!pair.hasGrade()) {
                grade.setSelection(1);
            } else {
                grade.setSelection(Arrays.asList(ScheduleData.GRADE).indexOf(pair.grade)+2);
            }
        }
        if (dayModeSpinner != null) {
            dayModeSpinner.setSelection("tomorrow".equals(WidgetStore.dayMode(this)) ? 1 : 0);
        }
        renderPreview();
    }

    private void renderPreview() {
        if (state == null || previewText == null) return;
        ScheduleData.Pair pair = WidgetStore.pair(this);
        String mode = selectedDayMode();
        boolean isTomorrow = "tomorrow".equals(mode);
        String dayLabel = isTomorrow ? "ngày mai" : "hôm nay";
        if (pair == null) {
            state.setText("Bạn chưa lưu lớp.");
            previewText.setVisibility(View.GONE);
            return;
        }
        WidgetStore.Feed feed = WidgetStore.read(this);
        LocalDate targetDate = isTomorrow ? ScheduleData.dayVN(Instant.now()).plusDays(1) : ScheduleData.dayVN(Instant.now());
        ScheduleData.Day day = ScheduleData.day(feed.data, pair, targetDate);
        state.setText("Đã lưu " + pair.title() + " · " + (isTomorrow ? "Ngày mai" : "Hôm nay") + " · " + day.status(pair, feed.fromDisk));
        StringBuilder sb = new StringBuilder();
        sb.append("Xem trước ").append(dayLabel).append(" (").append(ScheduleData.label(targetDate)).append("):\n");
        if (day.lines.isEmpty()) {
            String emptyText = day.empty(pair);
            if (isTomorrow && emptyText != null) emptyText = emptyText.replace("hôm nay", "ngày mai");
            sb.append("• ").append(emptyText);
        } else {
            for (int i = 0; i < Math.min(4, day.lines.size()); i++) {
                ScheduleData.Line line = day.lines.get(i);
                sb.append("• [").append(line.classCode).append("] ").append(line.title);
                String p = line.period();
                if (!p.isEmpty()) sb.append(" (").append(p).append(")");
                if (i + 1 < Math.min(4, day.lines.size())) sb.append("\n");
            }
            if (day.lines.size() > 4) sb.append("\n• +").append(day.lines.size() - 4).append(" mục khác");
        }
        previewText.setText(sb.toString());
        previewText.setVisibility(View.VISIBLE);
    }

    private void syncNow(boolean manual) {
        Future<?> work = WidgetStore.refresh(this, manual);
        if (work == null) return;
        new Thread(() -> {
            try { work.get(8, TimeUnit.SECONDS); } catch (Exception ignored) { }
            runOnUiThread(this::renderPreview);
        }, "setup-sync-ui").start();
    }

    private boolean save(ScheduleData.Pair pair) {
        if(!WidgetStore.savePair(this,pair)){ toast("Không lưu được lớp. Vui lòng thử lại."); return false; }
        WidgetStore.saveDayMode(this, selectedDayMode());
        restore();
        ScheduleWidget.setInitialPage(this, selectedDayMode());
        RefreshJob.ensurePeriodic(this);
        syncNow(true);
        RefreshJob.request(this,true);
        return true;
    }

    private void consider(Intent intent) {
        if (intent == null) return;
        Uri uri=intent.getData();
        if(!Intent.ACTION_VIEW.equals(intent.getAction()) || uri==null || !"lichhoc-widget".equals(uri.getScheme()) || !"setup".equals(uri.getHost())) return;
        ScheduleData.Pair pair=ScheduleData.parsePair(uri.getQueryParameter("pair"));
        if(pair==null) return;
        String dayParam = uri.getQueryParameter("day");
        String mode = "tomorrow".equals(dayParam) ? "tomorrow" : "today";
        String dayLabel = "tomorrow".equals(mode) ? " · Ngày mai" : " · Hôm nay";
        new AlertDialog.Builder(this).setTitle("Lưu lớp cho widget?").setMessage(pair.title() + dayLabel)
            .setPositiveButton("Lưu",(d,w)->{
                if (dayModeSpinner != null) dayModeSpinner.setSelection("tomorrow".equals(mode) ? 1 : 0);
                save(pair);
            }).setNegativeButton("Huỷ",null).show();
    }

    private void paste() {
        EditText entry=new EditText(this); entry.setHint("43H+10A12 hoặc 43H");
        entry.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS|InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        entry.setSingleLine();
        LinearLayout box=new LinearLayout(this); box.setPadding(dp(20),0,dp(20),0); box.addView(entry,new LinearLayout.LayoutParams(-1,-2));
        AlertDialog dialog=new AlertDialog.Builder(this).setTitle("Nhập mã thiết lập").setMessage("Ví dụ: 43H+10A12 hoặc 43H").setView(box)
            .setPositiveButton("Lưu",null).setNegativeButton("Huỷ",null).create();
        dialog.setOnShowListener(d->dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            ScheduleData.Pair pair=ScheduleData.parsePair(entry.getText().toString());
            if(pair==null) entry.setError("Dùng lớp Khóa 43 (ví dụ 43H) hoặc ghép với 10A10–10A14.");
            else if (save(pair)) dialog.dismiss();
        }));
        dialog.show();
    }

    private void pin() {
        if (WidgetStore.pair(this)==null){ toast("Chọn và lưu lớp trước khi thêm widget."); return; }
        AppWidgetManager manager=AppWidgetManager.getInstance(this);
        boolean requested = false;
        if(manager.isRequestPinAppWidgetSupported()) {
            requested = manager.requestPinAppWidget(new ComponentName(this,ScheduleWidget.class), null, RefreshReceiver.pinCallback(this));
        }
        if (requested) {
            toast("Đã gửi yêu cầu ghim. Nếu máy Xiaomi/MIUI chưa hiện bảng xác nhận, hãy nhấn giữ màn hình chính → Tiện ích → Tiện ích Android → Lịch học hôm nay.");
            return;
        }
        new AlertDialog.Builder(this).setTitle("Thêm widget thủ công")
            .setMessage("Nhấn giữ chỗ trống trên màn hình chính, chọn Tiện ích (Widget) rồi kéo Lịch học hôm nay ra màn hình.")
            .setPositiveButton("Đã hiểu",null).show();
    }
}
