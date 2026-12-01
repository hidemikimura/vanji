import { mount } from 'thane';
import { BenchApp } from './bench.js';

mount({ component: BenchApp, target: document.getElementById('app')! });
