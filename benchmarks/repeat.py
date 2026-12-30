"""Contention regression. Each run has its own database inventory."""
import run
run.token=run.api('sessions',{})['token']
for i in range(5):
    data=run.run(f'repeat-{i+1}',scenario='last',attempts=100,seats=1,workers=8,lock='exclusion')
    assert data['successful']==data['active']==1 and data['rejected']==99
