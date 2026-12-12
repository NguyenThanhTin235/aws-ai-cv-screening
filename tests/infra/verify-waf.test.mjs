import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const outputDir = process.env.WAF_CDK_OUT || path.join(os.tmpdir(), 'cv-portal-cdk-waf-out');
if (!fs.existsSync(outputDir)) {
  throw new Error(`WAF synth output not found at ${outputDir}. Run CDK synth with ENABLE_WAF=true and set WAF_CDK_OUT.`);
}

function readTemplate(fileName) {
  const filePath = path.join(outputDir, fileName);
  assert.ok(fs.existsSync(filePath), `Missing synthesized template: ${filePath}`);
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

const authTemplate = readTemplate('cv-portal-dev-auth-and-edge.template.json');
const apiTemplate = readTemplate('cv-portal-dev-compute-and-api.template.json');

test('WAF synth includes a Regional WebACL and all expected managed/rate rules', () => {
  const webAcl = Object.values(authTemplate.Resources || {}).find((resource) => resource.Type === 'AWS::WAFv2::WebACL');
  assert.ok(webAcl, 'Expected AWS::WAFv2::WebACL in auth-and-edge stack');
  assert.equal(webAcl.Properties.Scope, 'REGIONAL');
  const rules = webAcl.Properties.Rules || [];
  const names = new Set(rules.map((rule) => rule.Name));
  for (const expectedName of [
    'AWS-AWSManagedRulesCommonRuleSet',
    'AWS-AWSManagedRulesKnownBadInputsRuleSet',
    'AWS-AWSManagedRulesAmazonIpReputationList',
    'RateLimitPerIp'
  ]) {
    assert.ok(names.has(expectedName), `Missing WAF rule ${expectedName}`);
  }

  const rateRule = rules.find((rule) => rule.Name === 'RateLimitPerIp');
  assert.equal(rateRule.Statement.RateBasedStatement.Limit, 2000);
  assert.equal(rateRule.Statement.RateBasedStatement.AggregateKeyType, 'IP');
});

test('compute-and-api stack associates the WebACL with the API Gateway REST stage', () => {
  const association = Object.values(apiTemplate.Resources || {}).find(
    (resource) => resource.Type === 'AWS::WAFv2::WebACLAssociation'
  );
  assert.ok(association, 'Expected AWS::WAFv2::WebACLAssociation in compute-and-api stack');
  assert.ok(association.Properties.WebACLArn, 'WebACLArn must be set');
  assert.ok(association.Properties.ResourceArn, 'ResourceArn must point to the API Gateway stage');
  assert.match(JSON.stringify(association.Properties.ResourceArn), /\/stages\//);
});
