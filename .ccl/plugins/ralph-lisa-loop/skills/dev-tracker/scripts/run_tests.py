#!/usr/bin/env python3
"""Default Node suite bridge: empty discovery is a failure, not success."""
import argparse
from pathlib import Path
import sys
import unittest
parser=argparse.ArgumentParser()
parser.add_argument('--directory',default=str(Path(__file__).parent))
parser.add_argument('--pattern',default='test_*.py')
args=parser.parse_args()
suite=unittest.defaultTestLoader.discover(args.directory,pattern=args.pattern)
if suite.countTestCases()==0:
    print('Tracker tests unavailable: no tests discovered',file=sys.stderr)
    sys.exit(2)
result=unittest.TextTestRunner(verbosity=2).run(suite)
sys.exit(0 if result.wasSuccessful() else 1)
