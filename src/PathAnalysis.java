import java.util.*;

/** Structural coverage requirements and suggested graph-valid walks. */
public final class PathAnalysis {
    private PathAnalysis() {}
    public record Requirement(String id, String type, List<String> path) {
        public Map<String,Object> asJson() { return Map.of("id",id,"type",type,"path",path); }
    }
    public record Result(List<Requirement> requirements, Map<String,List<String>> suggestions) {}
    public static Result calculate(Graph graph) {
        List<Requirement> requirements=new ArrayList<>();
        Map<String,List<String>> adjacency=new LinkedHashMap<>();
        for(Graph.Node n:graph.nodes) adjacency.put(n.id(),new ArrayList<>());
        for(Graph.Edge e:graph.edges) adjacency.get(e.from).add(e.to);
        for(Graph.Node n:graph.nodes) requirements.add(new Requirement("node_"+n.id(),"node",List.of(n.id())));
        for(Graph.Edge e:graph.edges) requirements.add(new Requirement("edge_"+e.from+"_"+e.to,"edge",List.of(e.from,e.to)));
        for(Graph.Edge a:graph.edges) for(String end:adjacency.get(a.to))
            requirements.add(new Requirement("pair_"+a.from+"_"+a.to+"_"+end,"edge-pair",List.of(a.from,a.to,end)));
        List<List<String>> primes=primePaths(adjacency);
        for(int i=0;i<primes.size();i++) requirements.add(new Requirement("prime_"+(i+1),"prime",primes.get(i)));
        if(requirements.size()>7000) throw new IllegalArgumentException("Too many coverage requirements ("+requirements.size()+"); analyze a smaller method.");
        Map<String,List<String>> suggestions=new LinkedHashMap<>();
        for(Requirement r:requirements) {
            List<String> prefix=shortestPath(graph.entry,r.path().get(0),adjacency);
            List<String> suffix=shortestPath(r.path().get(r.path().size()-1),graph.exit,adjacency);
            if(prefix==null || suffix==null) continue;
            List<String> full=new ArrayList<>(prefix);
            full.addAll(r.path().subList(1,r.path().size()));
            full.addAll(suffix.subList(1,suffix.size()));
            suggestions.put(r.id(),full);
        }
        return new Result(requirements,suggestions);
    }
    public static List<String> shortestPath(String from,String to,Map<String,List<String>> adj) {
        if(from.equals(to)) return List.of(from);
        Deque<String> queue=new ArrayDeque<>();queue.add(from);
        Map<String,String> parent=new HashMap<>(); parent.put(from,null);
        while(!queue.isEmpty()) {
            String current=queue.remove();
            for(String other:adj.getOrDefault(current,List.of())) {
                if(parent.containsKey(other)) continue;
                parent.put(other,current);
                if(other.equals(to)) {
                    LinkedList<String> route=new LinkedList<>();
                    String step=to;while(step!=null) {route.addFirst(step);step=parent.get(step);}
                    return route;
                }
                queue.add(other);
            }
        }
        return null;
    }
    // Package-private so regression checks and benchmarks can compare enumerators directly.
    static List<List<String>> primePaths(Map<String,List<String>> adjacency) {
        Map<String,List<String>> incoming=new HashMap<>();
        for(String node:adjacency.keySet()) incoming.put(node,new ArrayList<>());
        for(var edge:adjacency.entrySet()) for(String to:edge.getValue()) incoming.get(to).add(edge.getKey());
        List<List<String>> prime=new ArrayList<>();
        int[] explored={0};
        for(String start:adjacency.keySet()) {
            Set<String> visited=new HashSet<>();visited.add(start);
            ArrayList<String> path=new ArrayList<>();path.add(start);
            dfs(start,start,adjacency,incoming,visited,path,prime,explored);
        }
        // Keep the original order: requirement IDs and suggested walks remain stable.
        prime.sort(Comparator.<List<String>>comparingInt(List::size).reversed()
                .thenComparing(p->String.join("-",p)));
        return prime;
    }
    private static void exploredPath(int[] explored) {
        // Count every explored simple path/cycle, including those we no longer retain.
        if(++explored[0]>6000) throw new IllegalArgumentException("Path enumeration exceeded 6,000 simple paths. Analyze a smaller method.");
    }
    private static void addPrime(List<String> path,List<List<String>> prime) {
        prime.add(List.copyOf(path));
        if(prime.size()>2000) throw new IllegalArgumentException("More than 2,000 prime paths. Try a smaller method.");
    }
    private static void dfs(String start,String current,Map<String,List<String>> adj,
                            Map<String,List<String>> incoming,Set<String> visited,
                            List<String> path,List<List<String>> prime,int[] explored) {
        exploredPath(explored);
        boolean forwardExtendable=false;
        for(String next:adj.getOrDefault(current,List.of())) {
            if(next.equals(start)) {
                // Every simple cycle is prime. Retain all rotations, as before.
                forwardExtendable=true;
                exploredPath(explored);
                path.add(start);
                addPrime(path,prime);
                path.remove(path.size()-1);
            } else if(!visited.contains(next)) {
                forwardExtendable=true;
                visited.add(next);path.add(next);
                dfs(start,next,adj,incoming,visited,path,prime,explored);
                path.remove(path.size()-1);visited.remove(next);
            }
        }
        if(forwardExtendable) return;
        // An open path is prime exactly when neither end can be extended.
        // A predecessor equal to current would close a cycle (already handled above).
        for(String previous:incoming.get(start))
            if(!visited.contains(previous) || previous.equals(current)) return;
        addPrime(path,prime);
    }
    public static boolean containsSubpath(List<String> complete,List<String> requirement) {
        if(requirement.size()>complete.size()) return false;
        for(int i=0;i<=complete.size()-requirement.size();i++) {
            boolean found=true;
            for(int j=0;j<requirement.size();j++)
                if(!complete.get(i+j).equals(requirement.get(j))) {found=false;break;}
            if(found) return true;
        }
        return false;
    }
    public static boolean validWalk(Graph g,List<String> walk) {
        if(walk==null || walk.size()<2 || !walk.get(0).equals(g.entry) || !walk.get(walk.size()-1).equals(g.exit)) return false;
        Set<String> arcs=new HashSet<>();for(Graph.Edge e:g.edges) arcs.add(e.from+"/"+e.to);
        for(int i=0;i<walk.size()-1;i++) if(!arcs.contains(walk.get(i)+"/"+walk.get(i+1))) return false;
        return true;
    }
}
