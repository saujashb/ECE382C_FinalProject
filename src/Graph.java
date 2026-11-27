import java.util.*;

/** A statement-level, directed control-flow graph for one Java method. */
public class Graph {
    public record Node(String id, String label, String type, long line) {}
    public static class Edge {
        public final String from, to;
        public String label;
        public Edge(String from, String to, String label) { this.from=from; this.to=to; this.label=label; }
        public String key() { return from+"\u0000"+to; }
    }
    public final String id, name;
    public final List<Node> nodes = new ArrayList<>();
    public final List<Edge> edges = new ArrayList<>();
    public final List<String> warnings = new ArrayList<>();
    public String entry, exit;
    private int nextId=0;

    public Graph(String id, String name) { this.id=id; this.name=name; }
    public String add(String label, String type, long line) {
        if (nodes.size() >= 240) throw new IllegalArgumentException("Method exceeds 240 CFG nodes. Analyze a smaller method.");
        String id="N"+nextId++;
        nodes.add(new Node(id, truncate(label, 120), type, line));
        return id;
    }
    private static String truncate(String value, int size) { return value.length()>size ? value.substring(0,size-1)+"…" : value; }
    public void edge(String from, String to, String label) {
        if (from==null || to==null) throw new IllegalStateException("CFG edge has a null endpoint");
        for(Edge e:edges) if(e.from.equals(from) && e.to.equals(to)) {
            if(label!=null && !label.isBlank() && !Arrays.asList(e.label.split(" / ")).contains(label)) {
                e.label=e.label.isBlank()?label:e.label+" / "+label;
            }
            return;
        }
        edges.add(new Edge(from,to,label==null?"":label));
    }
    /** Remove unreachable implementation fragments (e.g., statements after return). */
    public void prune() {
        Map<String,List<String>> adj=new HashMap<>();
        for(Edge e:edges) adj.computeIfAbsent(e.from,k->new ArrayList<>()).add(e.to);
        Set<String> live=new HashSet<>();
        ArrayDeque<String> q=new ArrayDeque<>(); q.add(entry); live.add(entry);
        while(!q.isEmpty()) for(String n:adj.getOrDefault(q.remove(),List.of())) if(live.add(n)) q.add(n);
        int before=nodes.size();
        nodes.removeIf(n->!live.contains(n.id()));
        edges.removeIf(e->!live.contains(e.from) || !live.contains(e.to));
        if(before>nodes.size()) warnings.add("Unreachable statements were omitted from the CFG.");
    }
    public Map<String,Object> asJson() {
        List<Object> n=new ArrayList<>(), e=new ArrayList<>();
        for(Node node:nodes) n.add(Map.of("id",node.id(),"label",node.label(),"type",node.type(),"line",node.line()));
        for(Edge edge:edges) e.add(Map.of("from",edge.from,"to",edge.to,"label",edge.label));
        Map<String,Object> result=new LinkedHashMap<>();
        result.put("id",id); result.put("name",name);result.put("entry",entry);result.put("exit",exit);
        result.put("nodes",n);result.put("edges",e);result.put("warnings",warnings);
        return result;
    }
}
