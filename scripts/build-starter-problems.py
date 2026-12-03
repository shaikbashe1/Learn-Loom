"""Builds src/data/starterProblems.json. Expected outputs come from the reference
solutions below, and the first test of each problem is checked against a
hand-written answer so a wrong reference cannot slip through."""
import json
import math
import sys


def two_sum(text):
    lines = text.split('\n')
    nums = list(map(int, lines[1].split()))
    target = int(lines[2])
    seen = {}
    for i, n in enumerate(nums):
        if target - n in seen:
            return f'{seen[target - n]} {i}'
        seen[n] = i
    return '-1 -1'


def balanced(text):
    pairs = {')': '(', ']': '[', '}': '{'}
    stack = []
    for ch in text.strip():
        if ch in '([{':
            stack.append(ch)
        elif not stack or stack.pop() != pairs[ch]:
            return 'NO'
    return 'NO' if stack else 'YES'


def binary_search(text):
    lines = text.split('\n')
    nums = list(map(int, lines[1].split()))
    target = int(lines[2])
    return str(nums.index(target)) if target in nums else '-1'


def second_largest(text):
    values = sorted(set(map(int, text.split('\n')[1].split())), reverse=True)
    return str(values[1]) if len(values) > 1 else '-1'


def fizzbuzz(text):
    out = []
    for i in range(1, int(text) + 1):
        out.append('FizzBuzz' if i % 15 == 0 else 'Fizz' if i % 3 == 0 else 'Buzz' if i % 5 == 0 else str(i))
    return '\n'.join(out)


def fib(text):
    a, b = 0, 1
    for _ in range(int(text)):
        a, b = b, a + b
    return str(a)


def is_prime(text):
    n = int(text)
    if n < 2:
        return 'NO'
    return 'YES' if all(n % d for d in range(2, int(math.isqrt(n)) + 1)) else 'NO'


def anagram(text):
    a, b = text.split('\n')
    return 'YES' if sorted(a.lower()) == sorted(b.lower()) else 'NO'


def max_subarray(text):
    nums = list(map(int, text.split('\n')[1].split()))
    best = current = nums[0]
    for n in nums[1:]:
        current = max(n, current + n)
        best = max(best, current)
    return str(best)


PROBLEMS = [
    dict(title='Sum of Two Numbers', difficulty='Easy', topic='Basics',
         description='Read two integers and print their sum.',
         input_format='One line with two integers a and b separated by a space.',
         output_format='One integer: a + b.',
         constraints=['-10^9 <= a, b <= 10^9'],
         hints=['Read the whole line and split it on the space.', 'Convert both parts to integers before adding.',
                'In C and C++ use a 64-bit type, because the sum can exceed 32 bits.'],
         solve=lambda t: str(sum(map(int, t.split()))), first='5',
         tests=['2 3', '10 20', '0 0', '-5 5', '-7 -8', '1000000000 1000000000', '-1000000000 1', '123456 654321']),
    dict(title='Reverse a String', difficulty='Easy', topic='Strings',
         description='Read a line of text and print it reversed.',
         input_format='One line of text (letters, digits and spaces).',
         output_format='The same characters in reverse order.',
         constraints=['1 <= length <= 1000'],
         hints=['Most languages can reverse a string in one step.', 'Otherwise walk from the last character to the first.',
                'Keep spaces exactly where the reversal puts them; only trailing space is ignored by the judge.'],
         solve=lambda t: t[::-1], first='olleh',
         tests=['hello', 'Quovexi', 'a', 'racecar', 'abc def', '12345', 'Hello World', 'aB']),
    dict(title='Count the Vowels', difficulty='Easy', topic='Strings',
         description='Count how many vowels (a, e, i, o, u, in either case) a line of text contains.',
         input_format='One line of text.', output_format='One integer: the number of vowels.',
         constraints=['1 <= length <= 1000'],
         hints=['Convert the text to one case first.', 'Check each character against the five vowels.',
                'The letter y does not count as a vowel here.'],
         solve=lambda t: str(sum(c in 'aeiou' for c in t.lower())), first='2',
         tests=['hello', 'AEIOU', 'rhythm', 'Programming is fun', 'a', 'xyz', 'Education', 'The quick brown fox']),
    dict(title='Largest Number in a List', difficulty='Easy', topic='Arrays',
         description='Given a list of integers, print the largest one.',
         input_format='The first line has n. The second line has n integers separated by spaces.',
         output_format='One integer: the largest value.',
         constraints=['1 <= n <= 1000', '-10^9 <= each value <= 10^9'],
         hints=['Start with the first value as the best so far.', 'Do not start from 0: every value may be negative.',
                'Compare each remaining value with the best so far.'],
         solve=lambda t: str(max(map(int, t.split('\n')[1].split()))), first='9',
         tests=['5\n3 9 2 7 1', '1\n42', '4\n-5 -2 -9 -1', '3\n7 7 7', '6\n1 2 3 4 5 6', '5\n100 -100 50 0 99',
                '2\n-1000000000 1000000000', '4\n0 0 0 0']),
    dict(title='Palindrome Check', difficulty='Easy', topic='Strings',
         description='A palindrome reads the same forwards and backwards. Ignoring case, decide whether the given word is a palindrome.',
         input_format='One word of letters and digits.', output_format='YES if it is a palindrome, otherwise NO.',
         constraints=['1 <= length <= 1000'],
         hints=['Convert to one case before comparing.', 'Compare the word with its reverse.',
                'Or compare characters from both ends, moving inwards.'],
         solve=lambda t: 'YES' if t.lower() == t.lower()[::-1] else 'NO', first='YES',
         tests=['racecar', 'hello', 'Madam', 'a', 'ab', 'abba', '12321', 'Level1']),
    dict(title='FizzBuzz', difficulty='Easy', topic='Loops',
         description='Print the numbers from 1 to n, one per line. For multiples of 3 print Fizz, for multiples of 5 print Buzz, and for multiples of both print FizzBuzz.',
         input_format='One integer n.', output_format='n lines.', constraints=['1 <= n <= 1000'],
         hints=['Check the multiple of both 3 and 5 first.', 'The remainder operator % tells you whether a number divides evenly.',
                'Print each value on its own line.'],
         solve=fizzbuzz, first='1\n2\nFizz', tests=['3', '5', '15', '1', '10', '30', '7', '16']),
    dict(title='Factorial', difficulty='Easy', topic='Mathematics',
         description='Print n! (the product of the integers from 1 to n). 0! is 1.',
         input_format='One integer n.', output_format='One integer: n!.', constraints=['0 <= n <= 20'],
         hints=['Multiply a running product by each number from 2 to n.', 'Remember that 0! is 1.',
                '20! does not fit in 32 bits: use a 64-bit type in C, C++ and Java.'],
         solve=lambda t: str(math.factorial(int(t))), first='120', tests=['5', '0', '1', '10', '3', '12', '20', '15']),
    dict(title='Nth Fibonacci Number', difficulty='Medium', topic='Dynamic Programming',
         description='The Fibonacci sequence starts 0, 1 and each later number is the sum of the two before it. Print F(n), where F(0) = 0 and F(1) = 1.',
         input_format='One integer n.', output_format='One integer: F(n).', constraints=['0 <= n <= 80'],
         hints=['Plain recursion is far too slow for large n.', 'Keep only the last two values and loop n times.',
                'F(80) needs a 64-bit integer.'],
         solve=fib, first='55', tests=['10', '0', '1', '2', '20', '50', '80', '33']),
    dict(title='Prime Check', difficulty='Medium', topic='Mathematics',
         description='Decide whether n is a prime number.',
         input_format='One integer n.', output_format='YES if n is prime, otherwise NO.', constraints=['0 <= n <= 10^9'],
         hints=['0 and 1 are not prime.', 'You only need to test divisors up to the square root of n.',
                'Testing every number below n is too slow for the largest inputs.'],
         solve=is_prime, first='YES', tests=['7', '1', '0', '2', '9', '97', '1000000007', '1000000000', '999999937']),
    dict(title='Second Largest Distinct Value', difficulty='Medium', topic='Arrays',
         description='Given a list of integers, print the second largest distinct value. If there is none, print -1.',
         input_format='The first line has n. The second line has n integers.',
         output_format='One integer.', constraints=['1 <= n <= 1000', '-10^9 <= each value <= 10^9'],
         hints=['Duplicates of the largest value do not count as second largest.', 'Track the largest and second largest in one pass.',
                'If every value is equal, the answer is -1.'],
         solve=second_largest, first='7',
         tests=['5\n3 9 2 7 1', '3\n5 5 5', '1\n8', '4\n9 9 8 8', '2\n1 2', '5\n-1 -2 -3 -4 -5', '6\n10 10 10 9 9 1', '3\n0 -1 0']),
    dict(title='Balanced Brackets', difficulty='Medium', topic='Stacks',
         description='Given a string made only of the characters ( ) [ ] { }, decide whether every bracket is closed by the matching bracket in the right order.',
         input_format='One line containing only brackets.', output_format='YES if balanced, otherwise NO.',
         constraints=['1 <= length <= 10^4'],
         hints=['Use a stack: push every opening bracket.', 'On a closing bracket, the top of the stack must be its partner.',
                'At the end the stack must be empty.'],
         solve=balanced, first='YES', tests=['()[]{}', '(]', '([{}])', '(((', ')(', '{[()()]}', '([)]', '()', '}']),
    dict(title='Two Sum', difficulty='Medium', topic='Hash Table',
         description='Given a list of integers and a target, find two different positions whose values add up to the target. Print the two zero-based positions, smaller first. Each test has exactly one answer, or none: then print -1 -1.',
         input_format='Line 1: n. Line 2: n integers. Line 3: the target.',
         output_format='Two integers separated by a space.', constraints=['2 <= n <= 10^4', '-10^9 <= each value, target <= 10^9'],
         hints=['Checking every pair works but is slow for large n.', 'Store each value you have seen with its position in a hash map.',
                'For each value, look up target minus that value.'],
         solve=two_sum, first='0 1',
         tests=['4\n2 7 11 15\n9', '3\n3 2 4\n6', '2\n3 3\n6', '4\n1 2 3 4\n100', '5\n-1 -2 -3 -4 -5\n-8', '4\n0 4 3 0\n0',
                '5\n1 5 9 13 17\n22', '3\n1000000000 1 -1000000000\n0']),
    dict(title='Binary Search', difficulty='Medium', topic='Binary Search',
         description='Given a list of distinct integers sorted in increasing order and a target, print the zero-based position of the target, or -1 if it is absent.',
         input_format='Line 1: n. Line 2: n sorted integers. Line 3: the target.',
         output_format='One integer.', constraints=['1 <= n <= 10^5'],
         hints=['Look at the middle element and discard half of the range.', 'Keep low and high bounds and stop when they cross.',
                'Compute the middle as low + (high - low) / 2 to avoid overflow.'],
         solve=binary_search, first='2',
         tests=['5\n1 3 5 7 9\n5', '5\n1 3 5 7 9\n4', '1\n10\n10', '1\n10\n3', '6\n-9 -4 0 2 8 20\n-9', '6\n-9 -4 0 2 8 20\n20',
                '4\n2 4 6 8\n9', '7\n1 2 3 4 5 6 7\n6']),
    dict(title='Anagram Check', difficulty='Medium', topic='Strings',
         description='Two words are anagrams if one can be rearranged into the other. Ignoring case, decide whether the two given words are anagrams.',
         input_format='Two lines, one word on each.', output_format='YES or NO.', constraints=['1 <= length <= 10^4'],
         hints=['Anagrams have the same letters with the same counts.', 'Sorting both words makes them equal if they are anagrams.',
                'Counting letters is faster than sorting.'],
         solve=anagram, first='YES',
         tests=['listen\nsilent', 'hello\nworld', 'Dusty\nStudy', 'a\na', 'ab\na', 'aabb\nabab', 'abc\nabd', 'Night\nThing']),
    dict(title='Maximum Subarray Sum', difficulty='Hard', topic='Dynamic Programming',
         description='Given a list of integers, find the contiguous part (at least one element) with the largest sum and print that sum.',
         input_format='Line 1: n. Line 2: n integers.', output_format='One integer: the largest sum.',
         constraints=['1 <= n <= 10^5', '-10^4 <= each value <= 10^4'],
         hints=['Trying every start and end is too slow.', 'At each position decide: extend the previous part, or start again here.',
                'If every value is negative, the answer is the largest single value.'],
         solve=max_subarray, first='6',
         tests=['9\n-2 1 -3 4 -1 2 1 -5 4', '1\n5', '3\n-3 -1 -2', '4\n1 2 3 4', '5\n5 -9 6 -2 3', '2\n-1 0',
                '6\n2 -1 2 -1 2 -1', '5\n-10 20 -30 40 -5']),
]

out = []
for p in PROBLEMS:
    assert len(p['tests']) >= 7 and len(p['hints']) >= 3, p['title']
    tests = [{'input': t, 'expected': p['solve'](t), 'hidden': i >= 2} for i, t in enumerate(p['tests'])]
    assert tests[0]['expected'].startswith(p['first']), (p['title'], tests[0]['expected'])
    assert all(t['expected'] for t in tests), p['title']
    out.append({
        'title': p['title'], 'description': p['description'], 'input_format': p['input_format'],
        'output_format': p['output_format'], 'difficulty': p['difficulty'], 'topic': p['topic'],
        'company_tags': [], 'constraints': p['constraints'], 'hints': p['hints'], 'time_limit_ms': 3000,
        'examples': [{'input': t['input'], 'output': t['expected'], 'explanation': ''} for t in tests if not t['hidden']],
        'tests': tests,
    })
with open(sys.argv[1], 'w', encoding='utf-8', newline='\n') as handle:
    json.dump(out, handle, indent=1)
    handle.write('\n')
print(len(out), 'problems,', sum(len(p['tests']) for p in out), 'tests')
