public class Example {
    public static int categorize(int value) {
        if (value < 0) {
            return -1;
        } else if (value == 0) {
            return 0;
        }
        int result = 0;
        for (int i = 0; i < value; i++) {
            if (i % 2 == 0) {
                result += 2;
            } else {
                result += 1;
            }
        }
        return result;
    }

    public static int countdown(int n) {
        int count = 0;
        while (n > 0) {
            n--;
            if (n == 2) continue;
            count++;
            if (count >= 6) break;
        }
        return count;
    }
}
