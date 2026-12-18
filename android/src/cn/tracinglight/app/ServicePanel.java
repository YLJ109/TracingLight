package cn.tracinglight.app;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.widget.*;
import java.util.function.Consumer;

/** Always available, including on the first launch without a network. */
final class ServicePanel extends ScrollView {
    private final Activity owner;
    private final LinearLayout card;
    private final int ink=Color.rgb(15,52,54), muted=Color.rgb(76,104,107), teal=Color.rgb(0,114,99);
    private int dp(int n) { return Math.round(n*getResources().getDisplayMetrics().density); }
    private void line(View child,int height,int top) {
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,height<0?height:dp(height));
        lp.topMargin=dp(top);
        card.addView(child,lp);
    }
    private TextView label(String value,int size,int color,boolean bold,int top) {
        TextView t=new TextView(owner);
        t.setText(value); t.setTextSize(size); t.setTextColor(color);
        t.setGravity(Gravity.CENTER); t.setLineSpacing(dp(3),1f);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        line(t,-2,top);
        return t;
    }
    private GradientDrawable shape(int fill,int radius) {
        GradientDrawable d=new GradientDrawable();d.setColor(fill);d.setCornerRadius(dp(radius));
        return d;
    }
    private Button action(String title, boolean filled, Runnable click) {
        Button b=new Button(owner);
        b.setText(title); b.setTextSize(16); b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setBackground(shape(filled?teal:Color.WHITE,24));
        b.setTextColor(filled?Color.WHITE:teal);
        b.setOnClickListener(v->click.run());
        line(b,48,filled?22:4);
        return b;
    }
    ServicePanel(Activity ctx,String origin,String status,boolean loading,
                 boolean edit,Consumer<String> connect,Runnable showEditor,String manual,Consumer<String> local) {
        super(ctx); owner=ctx;
        setFillViewport(true);
        setBackground(new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.rgb(205,247,242),Color.rgb(248,252,252)}));
        LinearLayout root=new LinearLayout(ctx);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setPadding(dp(22),dp(32),dp(22),dp(32));
        addView(root,new ScrollView.LayoutParams(-1,-2));
        card=new LinearLayout(ctx);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setPadding(dp(22),dp(28),dp(22),dp(18));
        card.setElevation(dp(3));card.setBackground(shape(Color.WHITE,26));
        int width=Math.min(dp(390),getResources().getDisplayMetrics().widthPixels-dp(44));
        root.addView(card,new LinearLayout.LayoutParams(width,-2));
        ImageView mark=new ImageView(ctx);
        mark.setImageResource(ctx.getApplicationInfo().icon);
        mark.setScaleType(ImageView.ScaleType.FIT_CENTER);
        line(mark,62,0);
        label("溯光",25,ink,true,10);
        label(status,15,muted,false,12);
        if (loading) {
            ProgressBar bar=new ProgressBar(ctx,null,android.R.attr.progressBarStyleHorizontal);
            bar.setIndeterminate(true);
            bar.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(teal));
            line(bar,6,22);
            action("服务设置",false,showEditor);
        } else if (edit) {
            EditText url=new EditText(ctx);
            boolean discovery=!AppConfig.DISCOVERY.isEmpty();
            if(discovery) action("自动查找局域网电脑",true,()->local.accept(""));
            url.setText(discovery && origin.equals(AppConfig.SERVER) ? manual :
                origin.equals("https://configure.invalid")?"":origin);
            url.setHint(discovery?"电脑 IP 或学校 HTTPS 地址":"https://");url.setSingleLine();
            url.setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
            url.setSelectAllOnFocus(true);url.setTextSize(15);url.setTextColor(ink);
            url.setPadding(dp(12),0,dp(12),0);
            GradientDrawable bg=shape(Color.rgb(248,252,252),12);
            bg.setStroke(dp(1),Color.rgb(187,216,214));url.setBackground(bg);
            line(url,50,18);
            action("保存并连接",!discovery,()->{
                String input=url.getText().toString();
                String ip=LanLink.privateIp(input);
                if(discovery && ip!=null) { local.accept(ip); return; }
                String next=ServiceOrigin.parse(input);
                if (next==null) { url.setError("请输入有效的 HTTPS 服务地址，不含路径"); return; }
                connect.accept(next);
            });
            if (!discovery && !AppConfig.SERVER.equals("https://configure.invalid"))
                action("使用默认服务",false,()->connect.accept(AppConfig.SERVER));
        } else {
            if(!AppConfig.DISCOVERY.isEmpty() && origin.equals(AppConfig.SERVER))
                label(manual.isEmpty()?"局域网 · 自动发现":"电脑 · "+manual,13,muted,false,14);
            else label(origin,13,muted,false,14);
            action("重新连接",true,()->connect.accept(origin));
            action("服务设置",false,showEditor);
        }
    }
}
