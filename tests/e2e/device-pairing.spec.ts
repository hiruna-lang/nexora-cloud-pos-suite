import {test,expect} from '@playwright/test';

test('pair a development register, verify its cookie and revoke centrally',async({page,browser})=>{
 const env=process.env;
 test.skip(!env.RUN_LIVE_E2E||!env.SEED_ADDITIONAL_OWNER_EMAIL||!env.SEED_DEMO_PASSWORD||!env.SEED_SUPER_ADMIN_EMAIL||!env.SEED_SUPER_ADMIN_PASSWORD,'Requires dedicated seeded test services');
 const name='Acceptance register '+Date.now();
 await page.goto('/?edition=restaurant&mode=demo');
 await page.getByLabel('Work Email').fill(env.SEED_ADDITIONAL_OWNER_EMAIL!);
 await page.getByLabel('Password').fill(env.SEED_DEMO_PASSWORD!);
 await page.getByRole('button',{name:'Sign In'}).click();
 await page.getByRole('link',{name:'Printers & Queue'}).click();
 await page.getByLabel('Device name').fill(name);
 await page.getByLabel('Register terminal').selectOption({index:1});
 await page.getByRole('button',{name:'Create pairing code'}).click();
 const code=await page.getByTestId('pairing-code').innerText();
 await page.getByLabel('Pairing code',{exact:true}).fill(code);
 await page.getByRole('button',{name:'Pair this browser'}).click();
 await expect(page.getByText('Browser paired.')).toBeVisible();
 expect((await page.context().cookies()).some(c=>c.name==='nexora_device'&&c.httpOnly)).toBe(true);
 await page.getByRole('button',{name:'Rotate device credential'}).click();
 await expect(page.getByText(/Credential rotated/)).toBeVisible();
 const check=page.getByRole('button',{name:'Check paired browser'});
 await check.click();
 await expect(page.getByText(/Device authenticated/)).toBeVisible();
 const admin=await browser.newPage();
 try{
   await admin.goto(env.E2E_ADMIN_URL??'http://localhost:5174');
   await admin.getByLabel('Nexora Staff Email').fill(env.SEED_SUPER_ADMIN_EMAIL!);
   await admin.getByLabel('Password').fill(env.SEED_SUPER_ADMIN_PASSWORD!);
   await admin.getByRole('button',{name:'Sign In to Control Plane'}).click();
   await admin.getByRole('button',{name:'Devices & Terminals'}).click();
   await admin.getByLabel('Find devices').fill(name);
   const row=admin.locator('details').filter({hasText:name}).locator('..');
   admin.once('dialog',d=>d.accept());
   await row.getByRole('button',{name:'Revoke',exact:true}).click();
   await expect(row.getByText('Revoked',{exact:true})).toBeVisible();
   await check.click();
   await expect(page.getByText(/not paired or has been revoked/)).toBeVisible();
 }finally{await admin.close();}
});