package cn.tracinglight.app;

import java.util.ArrayList;
import java.util.List;

final class LanLinkTest {
    public static void main(String[] args) throws Exception {
        String saved="192.168.1.35";
        String moved="192.168.43.17";
        List<String> calls=new ArrayList<>();
        LanLink.AddressFinder find=()->{
            calls.add("find");
            return moved;
        };

        LanLink.Attempt warm=LanLink.connect(saved,true,find,address->{
            calls.add(address);
            return 200;
        });
        assert warm.status==200 && saved.equals(warm.address);
        assert calls.equals(List.of(saved)) : calls;

        calls.clear();
        LanLink.Attempt cold=LanLink.connect(null,true,find,address->{
            calls.add(address);
            return 200;
        });
        assert cold.status==200 && moved.equals(cold.address);
        assert calls.equals(List.of("find",moved)) : calls;

        calls.clear();
        LanLink.Attempt fallback=LanLink.connect(saved,true,find,address->{
            calls.add(address);
            return address.equals(saved)?-2:200;
        });
        assert fallback.status==200 && moved.equals(fallback.address);
        assert calls.equals(List.of(saved,"find",moved)) : calls;

        calls.clear();
        LanLink.Attempt manual=LanLink.connect(saved,false,find,address->{
            calls.add(address);
            return -1;
        });
        assert manual.status==-1;
        assert calls.equals(List.of(saved)) : calls;

        LanLink.Attempt unavailable=LanLink.connect(saved,true,()->null,address->-1);
        assert unavailable.status==-1 && unavailable.address==null;
        System.out.println("LAN address reuse and discovery fallback passed");
    }
}
