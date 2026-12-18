package cn.tracinglight.app;

import java.io.Closeable;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;

/** Forward opaque TLS records. Only WebView and the school's server terminate TLS. */
final class LanLink implements Closeable {
    private final String announcement;
    private final int port;
    private final Set<Socket> sockets=ConcurrentHashMap.newKeySet();
    private final Semaphore slots=new Semaphore(24);
    private volatile boolean closed;
    private volatile DatagramSocket discovery;
    private volatile ServerSocket listener;
    private volatile InetAddress target;

    LanLink(String id,int port) {
        this.port=port;
        announcement="TracingLight/1 "+id;
    }

    static String privateIp(String input) {
        if(input==null) return null;
        String ip=input.trim().replaceFirst("^(?i:https://)","").replaceFirst("(:5000)?/?$","");
        if(!ip.matches("(10\\.|192\\.168\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.).*")) return null;
        String[] parts=ip.split("\\.",-1);
        if(parts.length!=4) return null;
        for(String part:parts) {
            if(!part.matches("0|[1-9][0-9]{0,2}") || Integer.parseInt(part)>255) return null;
        }
        return ip;
    }

    static boolean privatePeer(InetAddress address) {
        return address instanceof Inet4Address && address.isSiteLocalAddress();
    }

    interface AddressFinder {
        String find() throws IOException;
    }

    interface AddressProbe {
        int probe(String address) throws IOException;
    }

    static final class Attempt {
        final String address;
        final int status;

        Attempt(String address,int status) {
            this.address=address;
            this.status=status;
        }
    }

    static Attempt connect(String preferred,boolean automatic,AddressFinder finder,AddressProbe probe) throws IOException {
        String address=privateIp(preferred);
        int status=address==null?-1:probe.probe(address);
        if(status==HttpURLConnection.HTTP_OK || !automatic) return new Attempt(address,status);

        String discovered=privateIp(finder.find());
        return discovered==null ? new Attempt(null,status) : new Attempt(discovered,probe.probe(discovered));
    }

    String find(int timeoutMs) throws IOException {
        long end=System.nanoTime()+timeoutMs*1000000L;
        try(DatagramSocket udp=new DatagramSocket(null)) {
            discovery=udp;
            if(closed) throw new SocketException("Stopped");
            udp.bind(new InetSocketAddress(port));
            byte[] bytes=new byte[128];
            while(!closed) {
                int remaining=(int)((end-System.nanoTime())/1000000);
                if(remaining<1) return null;
                udp.setSoTimeout(remaining);
                DatagramPacket p=new DatagramPacket(bytes,bytes.length);
                try { udp.receive(p); } catch(SocketTimeoutException timeout) { return null; }
                if(privatePeer(p.getAddress()) && announcement.equals(
                    new String(bytes,0,p.getLength(),StandardCharsets.US_ASCII))) return p.getAddress().getHostAddress();
            }
            return null;
        } finally { discovery=null; }
    }

    synchronized void route(String ip) throws IOException {
        if(closed || privateIp(ip)==null) throw new IOException("Invalid LAN destination");
        InetAddress next=InetAddress.getByName(ip);
        if(!privatePeer(next)) throw new IOException("Expected a private IPv4 address");
        if(listener==null) {
            ServerSocket local=new ServerSocket();
            try {
                local.setReuseAddress(true);
                local.bind(new InetSocketAddress("127.0.0.1",port),24);
            } catch(IOException error) { local.close(); throw error; }
            listener=local;
            target=next;
            new Thread(()->accept(local),"tl-lan-listener").start();
        } else if(!next.equals(target)) {
            target=next;
            for(Socket socket:sockets) release(socket);
        }
    }

    private void accept(ServerSocket local) {
        while(!closed) {
            try {
                Socket incoming=local.accept();
                if(closed || !slots.tryAcquire()) { incoming.close(); continue; }
                sockets.add(incoming);
                new Thread(()->forward(incoming),"tl-lan-connect").start();
            } catch(IOException error) {
                if(!closed) close();
                return;
            }
        }
    }

    private void forward(Socket incoming) {
        Socket upstream=new Socket();
        sockets.add(upstream);
        try {
            if(closed) return;
            upstream.connect(new InetSocketAddress(target,port),2400);
            upstream.setTcpNoDelay(true);
            incoming.setTcpNoDelay(true);
            new Thread(()->copy(incoming,upstream),"tl-lan-upload").start();
            copy(upstream,incoming);
        } catch(IOException unavailable) {
            // Closing the local socket reports the failed connection to WebView.
        } finally {
            release(incoming);
            release(upstream);
            slots.release();
        }
    }

    private void copy(Socket from,Socket to) {
        try {
            InputStream in=from.getInputStream();
            OutputStream out=to.getOutputStream();
            byte[] buffer=new byte[16384];
            for(int n;(n=in.read(buffer))!=-1;) out.write(buffer,0,n);
            to.shutdownOutput();
        } catch(IOException disconnected) {
            release(from);
            release(to);
        }
    }

    private static void release(Closeable resource) {
        if(resource!=null) try { resource.close(); } catch(IOException alreadyClosed) { /* best effort */ }
    }
    private void release(Socket socket) {
        sockets.remove(socket);
        release((Closeable)socket);
    }
    @Override public synchronized void close() {
        closed=true;
        release(discovery);
        release(listener);
        for(Socket socket:sockets) release(socket);
    }
}
