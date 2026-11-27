import java.util.*;

/** Tiny safe JSON serializer for maps, lists, strings, booleans and numbers. */
public final class Json {
    private Json() {}
    public static String stringify(Object object) {
        if(object==null) return "null";
        if(object instanceof String s) return "\""+escape(s)+"\"";
        if(object instanceof Boolean || object instanceof Number) return object.toString();
        if(object instanceof Map<?,?> map) {
            StringJoiner sj=new StringJoiner(",","{","}");
            for(Map.Entry<?,?> e:map.entrySet()) sj.add(stringify(e.getKey().toString())+":"+stringify(e.getValue()));
            return sj.toString();
        }
        if(object instanceof Collection<?> collection) {
            StringJoiner sj=new StringJoiner(",","[","]");
            for(Object item:collection) sj.add(stringify(item));
            return sj.toString();
        }
        throw new IllegalArgumentException("Unexpected JSON type "+object.getClass());
    }
    private static String escape(String s) {
        StringBuilder out=new StringBuilder();
        for(int i=0;i<s.length();i++) {
            char c=s.charAt(i);
            switch(c) {
                case '"':out.append("\\\"");break;
                case '\\':out.append("\\\\");break;
                case '\n':out.append("\\n");break;
                case '\r':out.append("\\r");break;
                case '\t':out.append("\\t");break;
                default: if(c<32) out.append(String.format("\\u%04x",(int)c));else out.append(c);
            }
        }
        return out.toString();
    }
}
