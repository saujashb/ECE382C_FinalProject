import java.nio.file.*;
import java.util.*;

/** Differential regression checks and an optional, dependency-free microbenchmark.
 * Run benchmarks with: java -cp build PrimePathComparison
 * The original enumerator is kept here only as a correctness/performance reference.
 */
public final class PrimePathComparison {
    private PrimePathComparison() {}
    private static volatile Object sink;
    private record Reference(List<List<String>> prime,int storedPaths) {}
    private record Outcome(List<List<String>> paths,String error) {}

    // Original enumerate-all/sort/compare implementation, independent of the new DFS.
    private static Reference reference(Map<String,List<String>> adjacency) {
        List<List<String>> simple=new ArrayList<>();
        for(String start:adjacency.keySet()) {
            LinkedHashSet<String> visited=new LinkedHashSet<>();visited.add(start);
            ArrayList<String> path=new ArrayList<>();path.add(start);
            referenceDfs(start,start,adjacency,visited,path,simple);
        }
        simple.sort(Comparator.<List<String>>comparingInt(List::size).reversed()
                .thenComparing(p->String.join("-",p)));
        List<List<String>> prime=new ArrayList<>();
        for(List<String> candidate:simple) {
            boolean contained=false;
            for(List<String> longer:simple) {
                if(longer.size()<=candidate.size()) break;
                if(contains(longer,candidate)) {contained=true;break;}
            }
            if(!contained) prime.add(candidate);
            if(prime.size()>2000) throw new IllegalArgumentException("More than 2,000 prime paths. Try a smaller method.");
        }
        return new Reference(prime,simple.size());
    }
    private static void referenceDfs(String start,String current,Map<String,List<String>> adj,
                                     Set<String> visited,List<String> path,List<List<String>> all) {
        all.add(List.copyOf(path));
        if(all.size()>6000) throw new IllegalArgumentException("Path enumeration exceeded 6,000 simple paths. Analyze a smaller method.");
        for(String next:adj.getOrDefault(current,List.of())) {
            if(next.equals(start)) {
                ArrayList<String> cycle=new ArrayList<>(path);cycle.add(start);all.add(cycle);
                if(all.size()>6000) throw new IllegalArgumentException("Path enumeration exceeded 6,000 simple paths. Analyze a smaller method.");
            } else if(!visited.contains(next)) {
                visited.add(next);path.add(next);
                referenceDfs(start,next,adj,visited,path,all);
                path.remove(path.size()-1);visited.remove(next);
            }
        }
    }
    private static boolean contains(List<String> path,List<String> sub) {
        for(int i=0;i<=path.size()-sub.size();i++) {
            boolean matches=true;
            for(int j=0;j<sub.size();j++) if(!path.get(i+j).equals(sub.get(j))) {matches=false;break;}
            if(matches) return true;
        }
        return false;
    }
    private static Outcome outcome(Map<String,List<String>> adj,boolean original) {
        try {return new Outcome(original?reference(adj).prime():PathAnalysis.primePaths(adj),null);}
        catch(IllegalArgumentException e) {return new Outcome(null,e.getMessage());}
    }
    private static void compare(Map<String,List<String>> adj,String description) {
        Outcome old=outcome(adj,true),now=outcome(adj,false);
        if(old.error()!=null && now.error()!=null) return; // Either resource cap must reject; no partial results.
        if(!old.equals(now)) throw new AssertionError(description+"\nGraph: "+adj+"\nOriginal: "+old+"\nNew: "+now);
    }
    private static Map<String,List<String>> empty(int nodes) {
        Map<String,List<String>> adj=new LinkedHashMap<>();
        for(int i=0;i<nodes;i++) adj.put("N"+i,new ArrayList<>());
        return adj;
    }
    private static void edge(Map<String,List<String>> adj,int from,int to) {adj.get("N"+from).add("N"+to);}
    private static Map<String,List<String>> chain(int nodes) {
        var adj=empty(nodes);for(int i=1;i<nodes;i++) edge(adj,i-1,i);return adj;
    }
    private static Map<String,List<String>> diamonds(int count) {
        var adj=empty(3*count+1);
        for(int i=0;i<count;i++) {
            int base=3*i;edge(adj,base,base+1);edge(adj,base,base+2);
            edge(adj,base+1,base+3);edge(adj,base+2,base+3);
        }
        return adj;
    }
    private static Map<String,List<String>> adjacency(Graph graph) {
        var adj=empty(0);
        for(Graph.Node n:graph.nodes) adj.put(n.id(),new ArrayList<>());
        for(Graph.Edge e:graph.edges) adj.get(e.from).add(e.to);
        return adj;
    }
    private static void expect(Map<String,List<String>> adj,List<List<String>> expected,String description) {
        compare(adj,description);
        if(!new HashSet<>(PathAnalysis.primePaths(adj)).equals(new HashSet<>(expected)))
            throw new AssertionError(description+": incorrect prime paths");
    }
    private static void limit(Map<String,List<String>> adj,String message) {
        for(boolean original:List.of(true,false)) {
            Outcome result=outcome(adj,original);
            if(result.error()==null || !result.error().contains(message))
                throw new AssertionError("Expected "+message+", got "+result+"; original="+original);
        }
    }
    static int checkCorrectness() {
        int checks=0;
        var isolated=empty(1);
        expect(isolated,List.of(List.of("N0")),"isolated vertex");checks++;
        edge(isolated,0,0);
        expect(isolated,List.of(List.of("N0","N0")),"self-loop replaces singleton");checks++;
        var cycle=chain(3);edge(cycle,2,0);
        expect(cycle,List.of(List.of("N0","N1","N2","N0"),List.of("N1","N2","N0","N1"),List.of("N2","N0","N1","N2")),"cycle rotations and closing-edge extension");checks++;
        expect(chain(4),List.of(List.of("N0","N1","N2","N3")),"backward-extendable suffixes");checks++;
        // All directed graphs through four vertices, including self-loops and disconnected graphs.
        for(int n=0;n<=4;n++) for(int mask=0;mask<(1<<(n*n));mask++) {
            var adj=empty(n);
            for(int i=0;i<n;i++) for(int j=0;j<n;j++) if((mask&(1<<(i*n+j)))!=0) edge(adj,i,j);
            compare(adj,"exhaustive n="+n+", mask="+mask);checks++;
        }
        Random random=new Random(382);
        for(int trial=0;trial<1000;trial++) {
            int n=5+random.nextInt(4);double density=.1+random.nextDouble()*.45;
            var adj=empty(n);
            for(int i=0;i<n;i++) for(int j=0;j<n;j++) if(random.nextDouble()<density) edge(adj,i,j);
            compare(adj,"seeded graph "+trial);checks++;
        }
        for(String code:List.of(
                "class A {int f(int n){int s=0;for(int i=0;i<n;i++){if(i==2)continue;if(i==4)break;s+=i;}return s;}}",
                "class A {int f(int n){while(n>0){int j=n;do{if(j==2)break;j--;}while(j>0);n--;}return n;}}",
                "class A {int f(int n){switch(n){case 1:n++;case 2:n+=2;break;default:n--;}return n;}}",
                "class A {void f(){for(;;){}}}",
                "class A {int f(){return 1;}}")) {
            for(Graph graph:Analyzer.analyze(code)) {compare(adjacency(graph),graph.name);checks++;}
        }
        // 109*110/2 = 5,995 explored paths: succeeds immediately below the cap.
        compare(chain(109),"below exploration limit");checks++;
        limit(chain(110),"6,000 simple paths");checks++;
        var manyPrimes=empty(92);
        for(int i=0;i<46;i++) for(int j=46;j<92;j++) edge(manyPrimes,i,j);
        limit(manyPrimes,"2,000 prime paths");checks++;
        return checks;
    }
    private static long timed(Map<String,List<String>> adj,boolean original,int iterations) {
        long before=System.nanoTime();
        for(int i=0;i<iterations;i++) sink=original?reference(adj).prime():PathAnalysis.primePaths(adj);
        return System.nanoTime()-before;
    }
    public static void main(String[] args) throws Exception {
        System.out.println("Java "+System.getProperty("java.version")+"; warmed, alternating runs; median of 9 batches.");
        System.out.println("Times measure prime-path enumeration only (not parsing, BFS suggestions, HTTP or rendering).");
        Map<String,Map<String,List<String>>> cases=new LinkedHashMap<>();
        for(Graph graph:Analyzer.analyze(Files.readString(Path.of("examples/Example.java")))) cases.put(graph.name,adjacency(graph));
        cases.put("Linear chain (100)",chain(100));
        cases.put("Six diamonds",diamonds(6));
        cases.put("Eight diamonds",diamonds(8));
        var cycle=chain(20);edge(cycle,19,0);cases.put("Cycle (20)",cycle);
        var dense=empty(5);for(int i=0;i<5;i++) for(int j=0;j<5;j++) edge(dense,i,j);
        cases.put("Dense graph (5)",dense);
        System.out.printf("%-30s %9s %9s %12s %12s %9s%n","Graph","Old paths","New paths","Old ms","New ms","Speedup");
        for(var entry:cases.entrySet()) {
            var adj=entry.getValue();Reference original;
            try {original=reference(adj);}
            catch(IllegalArgumentException e) {System.out.println(entry.getKey()+": "+e.getMessage());continue;}
            var actual=PathAnalysis.primePaths(adj);
            if(!original.prime().equals(actual)) throw new AssertionError("Benchmark mismatch: "+entry.getKey());
            int iterations=Math.max(1,Math.min(50,50_000/original.storedPaths()));
            for(int i=0;i<30;i++) {timed(adj,true,1);timed(adj,false,1);}
            double[] oldTimes=new double[9],newTimes=new double[9];
            for(int i=0;i<9;i++) {
                if(i%2==0) {
                    oldTimes[i]=timed(adj,true,iterations)/1e6/iterations;
                    newTimes[i]=timed(adj,false,iterations)/1e6/iterations;
                } else {
                    newTimes[i]=timed(adj,false,iterations)/1e6/iterations;
                    oldTimes[i]=timed(adj,true,iterations)/1e6/iterations;
                }
            }
            Arrays.sort(oldTimes);Arrays.sort(newTimes);
            System.out.printf(Locale.ROOT,"%-30s %9d %9d %12.4f %12.4f %8.2fx%n",entry.getKey(),original.storedPaths(),actual.size(),oldTimes[4],newTimes[4],oldTimes[4]/newTimes[4]);
        }
        System.out.println("Path columns count retained completed sequences, not measured peak heap; both algorithms also use DFS working state.");
    }
}
