import com.sun.source.tree.*;
import com.sun.source.util.JavacTask;
import javax.tools.*;
import java.io.IOException;
import java.net.URI;
import java.util.*;

/** Uses the JDK's actual Java syntax parser: no regex parsing and no third-party dependencies. */
public final class Analyzer {
    private Analyzer() {}
    private static class SourceFile extends SimpleJavaFileObject {
        final String code;
        SourceFile(String code) { super(URI.create("string:///Source.java"),JavaFileObject.Kind.SOURCE); this.code=code; }
        @Override public CharSequence getCharContent(boolean ignoreEncodingErrors) { return code; }
    }
    private record Context(String breakTarget, String continueTarget) {}
    private static class Builder {
        final Graph g;
        final CompilationUnitTree unit;
        Builder(Graph g, CompilationUnitTree unit) { this.g=g;this.unit=unit; }
        long line(Tree t) {
            if(t==null) return 0;
            long start=com.sun.source.util.Trees.instance(taskRef.get()).getSourcePositions().getStartPosition(unit,t);
            return start<0?0:unit.getLineMap().getLineNumber(start);
        }
        String node(String label,String type,Tree t) {return g.add(label,type,line(t));}
        String actions(List<? extends StatementTree> statements,String next,Context c) {
            for(int i=statements.size()-1;i>=0;i--) next=statement(statements.get(i),next,c);
            return next;
        }
        String statement(StatementTree s,String next,Context c) {
            if(s==null) return next;
            switch(s.getKind()) {
                case BLOCK: return actions(((BlockTree)s).getStatements(),next,c);
                case EMPTY_STATEMENT: return next;
                case IF: {
                    IfTree t=(IfTree)s;
                    String condition=node("if ("+t.getCondition()+")","decision",s);
                    String yes=statement(t.getThenStatement(),next,c);
                    String no=t.getElseStatement()==null?next:statement(t.getElseStatement(),next,c);
                    g.edge(condition,yes,"true");g.edge(condition,no,"false");
                    return condition;
                }
                case WHILE_LOOP: {
                    WhileLoopTree t=(WhileLoopTree)s;
                    String condition=node("while "+t.getCondition(),"decision",s);
                    String body=statement(t.getStatement(),condition,new Context(next,condition));
                    g.edge(condition,body,"true");g.edge(condition,next,"false");
                    return condition;
                }
                case DO_WHILE_LOOP: {
                    DoWhileLoopTree t=(DoWhileLoopTree)s;
                    String condition=node("do / while "+t.getCondition(),"decision",s);
                    String body=statement(t.getStatement(),condition,new Context(next,condition));
                    g.edge(condition,body,"true");g.edge(condition,next,"false");
                    return body;
                }
                case FOR_LOOP: {
                    ForLoopTree t=(ForLoopTree)s;
                    String condition=node("for ("+(t.getCondition()==null?"true":t.getCondition())+")","decision",s);
                    String updated=condition;
                    for(int i=t.getUpdate().size()-1;i>=0;i--) {
                        ExpressionStatementTree update=t.getUpdate().get(i);
                        String u=node(update.toString(),"action",update);
                        g.edge(u,updated,"");updated=u;
                    }
                    String body=statement(t.getStatement(),updated,new Context(next,updated));
                    g.edge(condition,body,"true");
                    if(t.getCondition()!=null) g.edge(condition,next,"false");
                    String first=condition;
                    for(int i=t.getInitializer().size()-1;i>=0;i--) {
                        StatementTree initial=t.getInitializer().get(i);
                        String init=node(initial.toString(),"action",initial);
                        g.edge(init,first,"");first=init;
                    }
                    return first;
                }
                case ENHANCED_FOR_LOOP: {
                    EnhancedForLoopTree t=(EnhancedForLoopTree)s;
                    String condition=node("for ("+t.getVariable()+" : "+t.getExpression()+")","decision",s);
                    String body=statement(t.getStatement(),condition,new Context(next,condition));
                    g.edge(condition,body,"next item");g.edge(condition,next,"done");return condition;
                }
                case RETURN: {
                    String n=node(s.toString(),"return",s); g.edge(n,g.exit,"");return n;
                }
                case THROW: {
                    String n=node(s.toString(),"return",s);g.edge(n,g.exit,"exception");
                    g.warnings.add("Thrown exceptions are represented as method exits; exceptional catch/control flow is not modeled.");return n;
                }
                case BREAK: {
                    BreakTree t=(BreakTree)s;
                    if(t.getLabel()!=null) throw unsupported(s,"labeled break");
                    if(c.breakTarget()==null) throw unsupported(s,"break outside loop/switch");
                    String n=node("break","action",s);g.edge(n,c.breakTarget(),"");return n;
                }
                case CONTINUE: {
                    ContinueTree t=(ContinueTree)s;
                    if(t.getLabel()!=null) throw unsupported(s,"labeled continue");
                    if(c.continueTarget()==null) throw unsupported(s,"continue outside loop");
                    String n=node("continue","action",s);g.edge(n,c.continueTarget(),"");return n;
                }
                case SWITCH: return buildSwitch((SwitchTree)s,next,c);
                case SYNCHRONIZED: {
                    SynchronizedTree t=(SynchronizedTree)s;
                    String first=statement(t.getBlock(),next,c);
                    String n=node("synchronized ("+t.getExpression()+")","action",s);
                    g.edge(n,first,"");return n;
                }
                case TRY: throw unsupported(s,"try/catch/finally (exceptional edges cannot be soundly approximated)");
                case LABELED_STATEMENT: throw unsupported(s,"labeled statements");
                case ASSERT: throw unsupported(s,"assert (conditional exception edges)");
                case YIELD: throw unsupported(s,"yield statements");
                case CLASS: throw unsupported(s,"local class declarations");
                default: {
                    // A statement is an atomic CFG node. Expression-internal branching is not modeled.
                    String n=node(s.toString(),"action",s);g.edge(n,next,"");return n;
                }
            }
        }
        String buildSwitch(SwitchTree t,String next,Context c) {
            String dispatch=node("switch ("+t.getExpression()+")","decision",t);
            List<? extends CaseTree> cases=t.getCases();
            String fallthrough=next;
            boolean hasDefault=false;
            List<String[]> branches=new ArrayList<>();
            for(int i=cases.size()-1;i>=0;i--) {
                CaseTree k=cases.get(i);
                boolean arrow=k.getCaseKind()==CaseTree.CaseKind.RULE;
                String target=arrow?next:fallthrough;
                String body;
                if(k.getStatements()!=null) body=actions(k.getStatements(),target,new Context(next,c.continueTarget()));
                else if(k.getBody() instanceof StatementTree stmt) body=statement(stmt,target,new Context(next,c.continueTarget()));
                else if(k.getBody() instanceof ExpressionTree ex) {
                    body=node(ex.toString(),"action",k);
                    g.edge(body,target,"");
                } else body=target;
                String label=k.getExpressions().isEmpty()?"default":"case "+k.getExpressions();
                if(k.getExpressions().isEmpty()) hasDefault=true;
                branches.add(new String[]{label,body});
                fallthrough=body;
            }
            for(String[] branch:branches) g.edge(dispatch,branch[1],branch[0]);
            if(!hasDefault) g.edge(dispatch,next,"no match");
            return dispatch;
        }
        IllegalArgumentException unsupported(Tree t,String feature) {
            return new IllegalArgumentException("Unsupported control flow at line "+line(t)+": "+feature+". This analyzer does not silently invent edges.");
        }
    }
    // Set only during a single synchronized analyze() request so line/source positions are accurate.
    private static final ThreadLocal<JavacTask> taskRef=new ThreadLocal<>();

    public static synchronized List<Graph> analyze(String source) {
        if(source==null || source.isBlank()) throw new IllegalArgumentException("Paste a Java class to analyze.");
        if(source.length()>100_000) throw new IllegalArgumentException("Source exceeds the 100 KB size limit.");
        JavaCompiler compiler=ToolProvider.getSystemJavaCompiler();
        if(compiler==null) throw new IllegalStateException("Run this application using a JDK 17+ (not a JRE).");
        DiagnosticCollector<JavaFileObject> diagnostics=new DiagnosticCollector<>();
        List<Graph> out=new ArrayList<>();
        try(StandardJavaFileManager fm=compiler.getStandardFileManager(diagnostics,null,null)) {
            JavacTask task=(JavacTask)compiler.getTask(null,fm,diagnostics,List.of("-proc:none"),null,List.of(new SourceFile(source)));
            taskRef.set(task);
            Iterable<? extends CompilationUnitTree> parsed=task.parse();
            for(Diagnostic<? extends JavaFileObject> d:diagnostics.getDiagnostics()) {
                if(d.getKind()==Diagnostic.Kind.ERROR)
                    throw new IllegalArgumentException("Java syntax error at line "+d.getLineNumber()+": "+d.getMessage(Locale.ENGLISH));
            }
            int[] index={0};
            for(CompilationUnitTree unit:parsed) {
                for(Tree type:unit.getTypeDecls()) {
                    if(type instanceof ClassTree ct) visitClass(ct,ct.getSimpleName().toString(),unit,out,index);
                }
            }
        } catch(IOException e) { throw new IllegalStateException("Could not parse Java source: "+e.getMessage(),e); }
        finally { taskRef.remove(); }
        if(out.isEmpty()) throw new IllegalArgumentException("No methods with bodies found. Paste a Java class with at least one method.");
        return out;
    }
    private static void visitClass(ClassTree ct,String className,CompilationUnitTree unit,List<Graph> out,int[] index) {
        for(Tree m:ct.getMembers()) {
            if(m instanceof MethodTree mt && mt.getBody()!=null) {
                String methodName=mt.getName().contentEquals("<init>")?className:mt.getName().toString();
                StringJoiner params=new StringJoiner(", ");
                for(VariableTree p:mt.getParameters()) params.add(p.getType().toString());
                Graph g=new Graph("m"+index[0]++,className+"."+methodName+"("+params+")");
                Builder b=new Builder(g,unit);
                g.exit=g.add("EXIT","exit",b.line(mt));
                String first=b.actions(mt.getBody().getStatements(),g.exit,new Context(null,null));
                g.entry=g.add("ENTRY","entry",b.line(mt));
                g.edge(g.entry,first,"");
                g.prune();
                g.warnings.add("Statement-level CFG: short-circuit operators, ternaries, implicit exceptions, and dynamic dispatch are not expanded into separate branches.");
                out.add(g);
            } else if(m instanceof ClassTree nested) visitClass(nested,className+"."+nested.getSimpleName(),unit,out,index);
        }
    }
}
