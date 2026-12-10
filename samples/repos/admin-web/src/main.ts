import { Component, signal } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';

@Component({
  selector: 'app-root',
  template: `<main><h1>admin-web (Angular)</h1><pre>{{ gateway() }}</pre></main>`,
})
class App {
  gateway = signal('loading...');

  constructor() {
    fetch('/api/')
      .then((r) => r.json())
      .then((body) => this.gateway.set(JSON.stringify(body, null, 2)))
      .catch((e: Error) => this.gateway.set(e.message));
  }
}

bootstrapApplication(App);
