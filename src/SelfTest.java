import java.util.*;

/** Dependency-free regression suite: run `java -ea -cp build SelfTest`. */
public class SelfTest {
    private static int tests=0;
    public static void main(String[] args) {
        basicIf(); loops(); switchCase(); unsupported(); syntaxError(); methodSelection(); coverage();
        tests+=PrimePathComparison.checkCorrectness();
        System.out.println("All "+tests+" regression tests passed.");
    }
    private static void check(boolean actual,String description) {
        tests++;if(!actual)throw new AssertionError(description);
    }
    private static Graph graph(String source) {return Analyzer.analyze(source).get(0);}
    private static Graph.Node find(Graph g,String text) {
        return g.nodes.stream().filter(n->n.label().contains(text)).findFirst().orElseThrow(()->new AssertionError("Missing CFG node: "+text));
    }
    private static void validate(Graph g) {
        Set<String> ids=new HashSet<>();for(Graph.Node n:g.nodes)ids.add(n.id());
        check(ids.contains(g.entry)&&ids.contains(g.exit),"entry and exit exist");
        for(Graph.Edge e:g.edges)check(ids.contains(e.from)&&ids.contains(e.to),"valid arc endpoints");
        PathAnalysis.Result p=PathAnalysis.calculate(g);
        for(Map.Entry<String,List<String>> suggestion:p.suggestions().entrySet()) {
            check(PathAnalysis.validWalk(g,suggestion.getValue()),"valid suggested walk: "+suggestion.getKey());
        }
        for(PathAnalysis.Requirement r:p.requirements()) if(p.suggestions().containsKey(r.id())) {
            check(PathAnalysis.containsSubpath(p.suggestions().get(r.id()),r.path()),"suggested walk actually covers "+r.id());
        }
    }
    private static void basicIf() {
        Graph g=graph("class A { int f(int x) { if(x>0) return 1; else return 0; } }");
        check(g.nodes.size()==5,"if has 5 nodes (entry, exit, branch, two returns)");
        check(g.edges.size()==5,"if has 5 arcs");
        check(g.edges.stream().anyMatch(e->e.label.contains("true")),"true edge exists");
        check(g.edges.stream().anyMatch(e->e.label.contains("false")),"false edge exists");
        validate(g);
    }
    private static void loops() {
        Graph g=graph("class A {int f(int x){int s=0; for(int i=0;i<x;i++){if(i==2)continue; if(i==4)break; s+=i;}return s;}}");
        Graph.Node cont=find(g,"continue"),brk=find(g,"break"),increment=find(g,"i++");
        check(g.edges.stream().anyMatch(e->e.from.equals(cont.id())&&e.to.equals(increment.id())),"continue routes to for-update");
        check(g.edges.stream().anyMatch(e->e.from.equals(brk.id())&&e.to.equals(find(g,"return s").id())),"break routes to after loop");
        validate(g);
        Graph dw=graph("class A {void f(){int i=0;do{i++;}while(i<3);}}");
        check(dw.nodes.stream().anyMatch(n->n.type().equals("decision")),"do while decision exists");
        validate(dw);
    }
    private static void switchCase() {
        Graph g=graph("class A {int f(int x){int a=0;switch(x){case 1:a=1;break;case 2:a=2;default:a++;}return a;}}");
        check(g.edges.stream().anyMatch(e->e.label.contains("case")),"case transitions exist");
        validate(g);
    }
    private static void unsupported() {
        try {graph("class A { void f(){ try { System.out.println(1); } finally { } } }");throw new AssertionError("expected try rejection");}
        catch(IllegalArgumentException e){check(e.getMessage().contains("Unsupported control flow"),"fail clearly on unsupported try");}
    }
    private static void syntaxError() {
        try {graph("class A { int f( { }");throw new AssertionError("expected syntax rejection");}
        catch(IllegalArgumentException e){check(e.getMessage().contains("syntax error"),"reports syntax error");}
    }
    private static void methodSelection() {
        var methods=Analyzer.analyze("class A {void a(){} int b(){return 1;}} class B {void c(){}}");
        check(methods.size()==3,"all 3 method declarations returned");
        check(methods.get(1).name.contains("A.b"),"method names right");
    }
    private static void coverage() {
        Graph g=graph("class A{int f(int x){if(x>0)return 1;return 0;}}");
        var result=PathAnalysis.calculate(g);
        check(result.requirements().stream().anyMatch(r->r.type().equals("node")),"node coverage present");
        check(result.requirements().stream().anyMatch(r->r.type().equals("edge")),"edge coverage present");
        check(result.requirements().stream().anyMatch(r->r.type().equals("edge-pair")),"edge-pair coverage present");
        check(result.requirements().stream().anyMatch(r->r.type().equals("prime")),"prime-path coverage present");
        check(!PathAnalysis.validWalk(g,List.of("N999","N333")),"invalid walk rejected");
        validate(g);
    }
}
