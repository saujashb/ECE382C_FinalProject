import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.Executors;

/** Local-only web server. Analyzes source text; never compiles or executes submitted programs. */
public final class Server {
    private static final Path WEB_ROOT=Path.of("web").toAbsolutePath().normalize();
    public static void main(String[] args) throws Exception {
        int port=args.length>0?Integer.parseInt(args[0]):8080;
        HttpServer http=HttpServer.create(new InetSocketAddress("127.0.0.1",port),0);
        http.createContext("/api/analyze",Server::analyze);
        http.createContext("/",Server::staticFile);
        http.setExecutor(Executors.newFixedThreadPool(4));
        http.start();
        System.out.println("CFG Analyzer ready at http://localhost:"+port);
        System.out.println("Press Ctrl+C to stop.");
    }
    private static void analyze(HttpExchange exchange) throws IOException {
        if(!exchange.getRequestMethod().equals("POST")) {response(exchange,405,"application/json",Json.stringify(Map.of("error","POST required")));return;}
        try {
            byte[] bytes=exchange.getRequestBody().readNBytes(100_001);
            if(bytes.length>100_000) throw new IllegalArgumentException("Source exceeds 100 KB limit.");
            List<Graph> graphs=Analyzer.analyze(new String(bytes,StandardCharsets.UTF_8));
            List<Object> methods=new ArrayList<>();
            for(Graph g:graphs) {
                PathAnalysis.Result coverage=PathAnalysis.calculate(g);
                Map<String,Object> method=g.asJson();
                List<Object> requirements=new ArrayList<>();
                for(PathAnalysis.Requirement r:coverage.requirements()) requirements.add(r.asJson());
                method.put("requirements",requirements);
                method.put("suggestions",coverage.suggestions());
                methods.add(method);
            }
            response(exchange,200,"application/json",Json.stringify(Map.of("methods",methods)));
        } catch(Exception e) {
            response(exchange,422,"application/json",Json.stringify(Map.of("error",e.getMessage()==null?"Analysis failed":e.getMessage())));
        }
    }
    private static void staticFile(HttpExchange exchange) throws IOException {
        if(!exchange.getRequestMethod().equals("GET")) {response(exchange,405,"text/plain","GET required");return;}
        String path=exchange.getRequestURI().getPath();
        if(path.equals("/")) path="/index.html";
        Path file=WEB_ROOT.resolve(path.substring(1)).normalize();
        if(!file.startsWith(WEB_ROOT) || !Files.isRegularFile(file)) {response(exchange,404,"text/plain","Not found");return;}
        String mime=path.endsWith(".css")?"text/css":path.endsWith(".js")?"text/javascript":path.endsWith(".svg")?"image/svg+xml":"text/html";
        byte[] bytes=Files.readAllBytes(file);
        exchange.getResponseHeaders().set("Content-Type",mime+"; charset=utf-8");
        exchange.getResponseHeaders().set("Cache-Control","no-store");
        exchange.sendResponseHeaders(200,bytes.length);
        try(OutputStream os=exchange.getResponseBody()){os.write(bytes);}
    }
    private static void response(HttpExchange exchange,int code,String mime,String message) throws IOException {
        byte[] bytes=message.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type",mime+"; charset=utf-8");
        exchange.getResponseHeaders().set("Cache-Control","no-store");
        exchange.sendResponseHeaders(code,bytes.length);
        try(OutputStream os=exchange.getResponseBody()){os.write(bytes);}
    }
}
