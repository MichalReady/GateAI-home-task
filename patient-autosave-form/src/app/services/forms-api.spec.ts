import { TestBed } from '@angular/core/testing';

import { FormsApi } from './forms-api';

describe('FormsApi', () => {
  let service: FormsApi;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(FormsApi);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
