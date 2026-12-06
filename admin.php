<?php
require_once __DIR__.'/auth.php';
fc_require_login();
$actor=fc_auth_user();
if(!fc_is_admin($actor))fc_admin_deny(403,'Administrator access required','Only the designated administrator can access this section.');
$error=null;
if($_SERVER['REQUEST_METHOD']==='POST') {
    if(!hash_equals(fc_auth_csrf(),(string)($_POST['csrf']??''))) {
        http_response_code(403);$error='Session expired. Reload this page before saving.';
    } else {
        try {
            fc_admin_update($_POST,$actor);
            $_SESSION['admin_flash']='Administration settings updated.';
            header('Location: admin.php',true,303);exit;
        } catch(InvalidArgumentException | RuntimeException $e) {
            http_response_code(400);$error=$e->getMessage();
        } catch(Throwable $e) {
            error_log('Administration save failed: '.$e->getMessage());http_response_code(503);$error='Settings could not be saved. Please try again.';
        }
    }
}
$state=fc_admin_state();$accounts=fc_auth_config()['users'];
function admin_h($value){return htmlspecialchars((string)$value,ENT_QUOTES,'UTF-8');}
function admin_fields($state){?><input type="hidden" name="csrf" value="<?=admin_h(fc_auth_csrf())?>"><input type="hidden" name="version" value="<?=(int)$state['version']?>"><?php }
$page_title='Administration';$page_subtitle='System controls and team access';
require __DIR__.'/includes/header.php';
?>
<link rel="stylesheet" href="assets/admin.css?v=1">
<div class="admin-intro"><div><p class="admin-kicker">Administrator workspace</p><h2>Keep your workspace running smoothly.</h2><p>Manage operating modes and access for your team. Only <?=admin_h($actor['email'])?> can use these controls.</p></div><span class="admin-mode"><?=admin_h(['normal'=>'Normal operation','read_only'=>'Read-only mode','maintenance'=>'Maintenance mode'][$state['mode']])?></span></div>
<?php if($error):?><div class="err-box" role="alert"><?=admin_h($error)?></div><?php endif?>
<?php if(isset($_SESSION['admin_flash'])):?><p class="admin-success" role="status"><?=admin_h($_SESSION['admin_flash'])?></p><?php unset($_SESSION['admin_flash']);endif?>
<?php if(!empty($state['storage_error'])):?><p class="err-box">Saved settings could not be read. Team access is paused. Saving an operating mode will restore settings; review account access afterward.</p><?php endif?>
<div class="admin-grid">
<section class="card"><div class="card-hdr"><h2 class="card-title">Operating mode</h2></div><div class="card-body">
<form method="post"><?php admin_fields($state);?><input type="hidden" name="action" value="mode">
<fieldset class="admin-modes"><legend>Choose how the team can use the system</legend>
<?php foreach(['normal'=>['Normal','Team members can work as usual.'],'read_only'=>['Read-only','Allow viewing and downloads. Pause creating, editing, and deleting records.'],'maintenance'=>['Maintenance','Pause team access while you work. Your administrator account stays available.']] as $value=>$mode):?>
<label class="admin-mode-choice"><input type="radio" name="mode" value="<?=$value?>" <?=$state['mode']===$value?'checked':''?> required><span><strong><?=$mode[0]?></strong><small><?=$mode[1]?></small></span></label>
<?php endforeach?></fieldset>
<label class="admin-field">Maintenance message<textarea name="message" maxlength="500" rows="3"><?=admin_h($state['message'])?></textarea></label>
<p class="admin-help">Changes take effect on the team's next request. Your account can always restore normal operation.</p>
<button class="btn btn-p" type="submit">Save operating mode</button>
</form></div></section>
<section class="card"><div class="card-hdr"><h2 class="card-title">Session controls</h2></div><div class="card-body">
<h3 class="admin-subtitle">Sign out other accounts</h3><p class="admin-help">End existing sessions for every other team account on their next request. They can sign in again unless suspended. Your administrator session stays active.</p>
<form method="post" onsubmit="return confirm('Sign out all other team accounts? They will need to sign in again.');"><?php admin_fields($state);?><button class="btn btn-d" name="action" value="sign_out">Sign out other accounts</button></form>
<hr class="admin-rule"><h3 class="admin-subtitle">Review records</h3><p class="admin-help">Inspect who changed business records and review the accounting registers.</p><div class="admin-links"><a class="btn btn-s" href="footprints.php">Data footprints</a><a class="btn btn-s" href="accounting.php">Accounting</a></div>
<p class="admin-help">Database setup and accounting imports are now restricted to your administrator account.</p>
</div></section>
</div>
<section class="card"><div class="card-hdr"><h2 class="card-title">Team access</h2><span class="card-sub"><?=count($accounts)?> provisioned accounts</span></div><div class="card-body"><p class="admin-help">Suspending an account blocks new sign-ins and ends its current sessions. Restoring access requires a fresh sign-in. Passwords and existing records are unchanged.</p>
<div class="admin-accounts">
<?php foreach($accounts as $email=>$account):$owner=fc_is_admin(['email'=>$email]);$disabled=!$owner && !empty($state['disabled'][$email]);?>
<article class="admin-account"><div><strong><?=admin_h($account['name']??$email)?></strong><p><?=admin_h($email)?></p><span class="admin-status <?=$disabled?'is-suspended':''?>"><?=$owner?'Administrator':($disabled?'Suspended':'Active')?></span></div>
<?php if($owner):?><span class="admin-help">Protected administrator</span><?php else:?><form method="post" <?=$disabled?'':'onsubmit="return confirm(\'Suspend this account and end its sessions?\');"'?>><?php admin_fields($state);?><input type="hidden" name="email" value="<?=admin_h($email)?>"><button class="btn <?=$disabled?'btn-s':'btn-d'?>" name="action" value="<?=$disabled?'restore':'suspend'?>"><?=$disabled?'Restore access':'Suspend account'?></button></form><?php endif?>
</article><?php endforeach?></div></div></section>
<section class="card admin-history"><div class="card-hdr"><h2 class="card-title">Administration history</h2><span class="card-sub">Latest 200 changes · UTC</span></div><div class="card-body">
<?php if(!$state['history']):?><p class="admin-help">Operating mode and account access changes will appear here.</p><?php endif?>
<ol class="admin-history-list"><?php foreach($state['history'] as $event):?><li><div><strong><?=admin_h(['mode'=>'Operating mode updated','suspend'=>'Account suspended','restore'=>'Account restored','sign_out'=>'Team sessions ended'][$event['action']]??$event['action'])?></strong><p><?=admin_h($event['target'])?></p><small><?=admin_h($event['actor'])?></small></div><time><?=admin_h($event['at'])?></time></li><?php endforeach?></ol>
</div></section>
<?php require __DIR__.'/includes/footer.php'; ?>
